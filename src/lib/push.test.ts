// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OFFLINE } from '@/test/fakeDb'
import { signOut } from '@/services/auth'

const db = await vi.hoisted(async () => (await import('@/test/fakeDb')).createFakeDb())
vi.mock('@/lib/supabase', () => ({
  supabase: { ...db.client, auth: { signOut: async () => ({ error: null }) } },
}))

vi.stubEnv('VITE_VAPID_PUBLIC_KEY', 'BEl6')
const { disablePush, enablePush, getPushState } = await import('./push')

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
  const pushManager = {
    getSubscription: async () => current,
    subscribe: async () => (current = subscription),
  }
  vi.stubGlobal('Notification', { permission, requestPermission: async () => permission })
  vi.stubGlobal('PushManager', class {})
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve({ pushManager }) },
  })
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

  // BUG: getPushState (lib/push.ts:32) solo mira el navegador; quitar `.fails` al arreglarlo.
  it.fails('si el servidor no guardó el dispositivo, no figura como activado', async () => {
    db.fail(OFFLINE)
    await expect(enablePush('user-a')).rejects.toThrow()
    expect(await getPushState()).toBe('off')
  })

  // BUG: signOut (services/auth.ts:94) deja la suscripción viva; quitar `.fails` al arreglarlo.
  it.fails('al cerrar sesión, el dispositivo deja de recibir los avisos de esa cuenta', async () => {
    await enablePush('user-a')
    await signOut()
    expect(saved()).toEqual([])
  })
})
