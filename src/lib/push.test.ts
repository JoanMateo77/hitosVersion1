// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OFFLINE } from '@/test/fakeDb'

const db = await vi.hoisted(async () => (await import('@/test/fakeDb')).createFakeDb())
/** Lo que el servidor aún guardaba al cerrar la sesión: después ya no se puede borrar (RLS). */
const atSignOut = vi.hoisted(() => ({ rows: -1 }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    ...db.client,
    auth: {
      signOut: async () => {
        atSignOut.rows = db.rows('push_subscriptions').length
        return { error: null }
      },
    },
  },
}))

vi.stubEnv('VITE_VAPID_PUBLIC_KEY', 'BEl6')
const { PUSH_REMOVAL_LIMIT_MS, disablePush, enablePush, getPushState } = await import('./push')
const { signOut } = await import('@/services/auth')

/** Navegador con una sola suscripción posible, como el real. */
function fakeBrowser(permission: 'granted' | 'denied' = 'granted') {
  let current: object | null = null
  const subscription = {
    endpoint: 'https://push.example/device',
    toJSON: () => ({ endpoint: 'https://push.example/device', keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: async () => {
      current = null
      return true
    },
  }
  const shown = { close: vi.fn() }
  const pushManager = {
    getSubscription: async () => current,
    subscribe: async () => (current = subscription),
  }
  vi.stubGlobal('Notification', { permission, requestPermission: async () => permission })
  vi.stubGlobal('PushManager', class {})
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve({ pushManager, getNotifications: async () => [shown] }) },
  })
  return { shown, subscribed: () => current !== null }
}

const saved = () => db.rows('push_subscriptions')

beforeEach(() => {
  db.reset()
  fakeBrowser()
})
afterEach(() => vi.unstubAllGlobals())

describe('recordatorios push', () => {
  it('activar guarda el dispositivo para esa persona; repetir no lo duplica', async () => {
    await enablePush('user-a')
    await enablePush('user-a')
    expect(saved()).toHaveLength(1)
    expect(saved()[0]).toMatchObject({ user_id: 'user-a', endpoint: 'https://push.example/device' })
    expect(await getPushState()).toBe('on')
  })

  it('sin permiso no guarda nada', async () => {
    fakeBrowser('denied')
    await expect(enablePush('user-a')).rejects.toThrow('rechazado')
    expect(saved()).toEqual([])
    expect(await getPushState()).toBe('blocked')
  })

  it('desactivar borra la suscripción del navegador y del servidor', async () => {
    await enablePush('user-a')
    await disablePush()
    expect(saved()).toEqual([])
    expect(await getPushState()).toBe('off')
  })

  it('si el servidor no guardó el dispositivo, no figura como activado y se puede reintentar', async () => {
    db.fail(OFFLINE)
    await expect(enablePush('user-a')).rejects.toThrow('No pudimos activar los recordatorios')
    expect(await getPushState()).toBe('off')

    db.fail(null)
    await enablePush('user-a')
    expect(saved()).toHaveLength(1)
    expect(await getPushState()).toBe('on')
  })

  it('un fallo al volver a guardar no quita una suscripción que ya estaba activa', async () => {
    await enablePush('user-a')
    db.fail(OFFLINE)
    await expect(enablePush('user-a')).rejects.toThrow()
    expect(await getPushState()).toBe('on')
  })

  it('al cerrar sesión, el dispositivo deja de recibir los avisos de esa cuenta', async () => {
    const browser = fakeBrowser()
    await enablePush('user-a')
    await signOut()
    expect(saved()).toEqual([])
    expect(atSignOut.rows).toBe(0)
    expect(browser.subscribed()).toBe(false)
    expect(browser.shown.close).toHaveBeenCalled()
  })

  it('sin red cierra sesión igual y el navegador queda sin suscripción', async () => {
    const browser = fakeBrowser()
    await enablePush('user-a')
    db.fail(OFFLINE)
    await signOut()
    expect(browser.subscribed()).toBe(false)
    expect(atSignOut.rows).toBe(1)
  })

  it('si el servidor no responde, el navegador se cancela y cerrar sesión no se cuelga', async () => {
    const browser = fakeBrowser()
    await enablePush('user-a')
    vi.useFakeTimers()
    db.hold()
    const done = signOut()
    await vi.advanceTimersByTimeAsync(PUSH_REMOVAL_LIMIT_MS)
    await expect(done).resolves.toBeUndefined()
    expect(browser.subscribed()).toBe(false)
    vi.useRealTimers()
  })

  it('sin service worker activo, cerrar sesión no espera para siempre', async () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: new Promise(() => {}) },
    })
    atSignOut.rows = -1
    vi.useFakeTimers()
    const done = signOut()
    await vi.advanceTimersByTimeAsync(PUSH_REMOVAL_LIMIT_MS)
    await expect(done).resolves.toBeUndefined()
    expect(atSignOut.rows).toBe(0)
    vi.useRealTimers()
  })
})
