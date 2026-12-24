import { describe, expect, it, vi } from 'vitest'
import source from '../../public/push-sw.js?raw'

type Handler = (event: unknown) => void

/** Ejecuta public/push-sw.js con un `self` falso y devuelve sus manejadores. */
function loadWorker(windows: unknown[] = []) {
  const handlers: Record<string, Handler> = {}
  const self = {
    addEventListener: (type: string, handler: Handler) => (handlers[type] = handler),
    registration: { showNotification: vi.fn(async () => {}) },
  }
  const clients = { matchAll: async () => windows, openWindow: vi.fn(async () => {}) }
  new Function('self', 'clients', source)(self, clients)
  const dispatch = async (type: string, event: object) => {
    let pending: unknown
    handlers[type]({ ...event, waitUntil: (p: unknown) => (pending = p) })
    await pending
  }
  return { dispatch, show: self.registration.showNotification, clients }
}

const notification = (url: string) => ({ close: vi.fn(), data: { url } })

describe('service worker de recordatorios', () => {
  it('muestra el aviso que manda el servidor y guarda a dónde lleva', async () => {
    const { dispatch, show } = loadWorker()
    await dispatch('push', { data: { json: () => ({ title: 'Inglés', body: '6 p. m.', url: '/metas/1' }) } })
    expect(show).toHaveBeenCalledWith('Inglés', expect.objectContaining({ body: '6 p. m.', data: { url: '/metas/1' } }))
  })

  it('un payload ilegible igual muestra un aviso', async () => {
    const { dispatch, show } = loadWorker()
    await dispatch('push', {
      data: {
        json: () => {
          throw new SyntaxError('no es JSON')
        },
      },
    })
    expect(show).toHaveBeenCalledWith('Lógralo', expect.anything())
  })

  it('tocar el aviso reutiliza la ventana abierta', async () => {
    const open = { navigate: vi.fn(), focus: vi.fn() }
    const { dispatch, clients } = loadWorker([open])
    await dispatch('notificationclick', { notification: notification('/metas/1') })
    expect(open.navigate).toHaveBeenCalledWith('/metas/1')
    expect(open.focus).toHaveBeenCalled()
    expect(clients.openWindow).not.toHaveBeenCalled()
  })

  it('sin ventana abierta, abre la app donde dice el aviso', async () => {
    const { dispatch, clients } = loadWorker()
    await dispatch('notificationclick', { notification: notification('/metas/1') })
    expect(clients.openWindow).toHaveBeenCalledWith('/metas/1')
  })
})
