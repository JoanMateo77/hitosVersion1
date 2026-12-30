// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { watchAppUpdates } from './appUpdate'

function fakeServiceWorker(controlled = true) {
  const container = new EventTarget() as EventTarget & { controller: object | null; register: () => Promise<unknown> }
  const registration = new EventTarget() as EventTarget & { waiting: unknown; installing: unknown }
  registration.waiting = null
  container.controller = controlled ? {} : null
  container.register = async () => registration
  const worker = { postMessage: vi.fn(() => container.dispatchEvent(new Event('controllerchange'))) }
  return {
    container,
    worker,
    /** Termina de instalarse una versión nueva. */
    publish() {
      registration.installing = Object.assign(new EventTarget(), { state: 'installed' })
      registration.dispatchEvent(new Event('updatefound'))
      registration.waiting = worker
      ;(registration.installing as EventTarget).dispatchEvent(new Event('statechange'))
    },
  }
}

let visibility: DocumentVisibilityState = 'visible'
function show(state: DocumentVisibilityState) {
  visibility = state
  document.dispatchEvent(new Event('visibilitychange'))
}
/** Uno por prueba: los avisos de `document` de las anteriores siguen vivos. */
let reload = vi.fn()
async function start(sw: ReturnType<typeof fakeServiceWorker>) {
  await watchAppUpdates(sw.container as unknown as ServiceWorkerContainer, reload)
}

beforeEach(() => {
  document.body.innerHTML = ''
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  reload = vi.fn()
})

describe('versión nueva de la app', () => {
  it('no recarga con la app a la vista; lo hace al dejarla', async () => {
    const sw = fakeServiceWorker()
    await start(sw)
    sw.publish()
    expect(reload).not.toHaveBeenCalled()
    show('hidden')
    expect(reload).toHaveBeenCalledOnce()
  })

  it.each([
    ['hay un formulario a medio llenar', '<textarea></textarea>', true],
    ['hay una hoja abierta', '<div role="dialog"></div>', false],
    ['hay una sesión o un asistente en pantalla', '<main class="flow-screen"></main>', false],
  ])('espera si %s, aunque se deje la app', async (_caso, html, type) => {
    document.body.innerHTML = html
    if (type) document.querySelector('textarea')!.value = 'a medias'
    const sw = fakeServiceWorker()
    await start(sw)
    sw.publish()
    show('hidden')
    expect(sw.worker.postMessage).not.toHaveBeenCalled()
    document.body.innerHTML = ''
    show('visible')
    show('hidden')
    expect(reload).toHaveBeenCalledOnce()
  })

  it('si otra pestaña activa la versión, esta espera a su propio momento', async () => {
    document.body.innerHTML = '<div role="dialog"></div>'
    const sw = fakeServiceWorker()
    await start(sw)
    sw.container.dispatchEvent(new Event('controllerchange'))
    show('hidden')
    expect(reload).not.toHaveBeenCalled()
    document.body.innerHTML = ''
    show('hidden')
    expect(reload).toHaveBeenCalledOnce()
  })

  it('la primera instalación no recarga', async () => {
    const sw = fakeServiceWorker(false)
    await start(sw)
    sw.publish()
    sw.container.dispatchEvent(new Event('controllerchange'))
    show('hidden')
    expect(reload).not.toHaveBeenCalled()
  })
})
