// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OFFLINE } from '@/test/fakeDb'

const db = await vi.hoisted(async () => (await import('@/test/fakeDb')).createFakeDb())
/** Lo que el servidor aún guardaba al cerrar la sesión: después ya no se puede borrar (RLS). */
const atSignOut = vi.hoisted(() => ({ rows: -1 }))
const signedIn = vi.hoisted(() => ({ value: 'user-a' as string | null }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    ...db.client,
    auth: {
      getSession: async () => ({ data: { session: signedIn.value ? { user: { id: signedIn.value } } : null }, error: null }),
      signOut: async () => {
        atSignOut.rows = db.rows('push_subscriptions').length
        return { error: null }
      },
    },
  },
}))

vi.stubEnv('VITE_VAPID_PUBLIC_KEY', 'BEl6')
const { PUSH_REMOVAL_LIMIT_MS, disablePush, enablePush, getPushState, syncTimezone } = await import('./push')
const { signOut } = await import('@/services/auth')

/** Navegador con una sola suscripción posible, como el real. */
function fakeBrowser(permission: 'granted' | 'denied' = 'granted') {
  let current: object | null = null
  let created = 0
  let queue: Promise<unknown> = Promise.resolve()
  /** Web Locks: happy-dom no lo trae. */
  const locks = {
    request: (_name: string, task: () => Promise<unknown>) => {
      const run = queue.then(task)
      queue = run.catch(() => {})
      return run
    },
  }
  Object.defineProperty(navigator, 'locks', { configurable: true, value: locks })
  let unsubscribeFails = false
  /** Cada alta estrena dirección, como en el navegador real. */
  function subscription() {
    const endpoint = ++created === 1 ? 'https://push.example/device' : `https://push.example/device-${created}`
    return {
      endpoint,
      toJSON: () => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } }),
      unsubscribe: async () => {
        if (unsubscribeFails) throw new Error('AbortError')
        current = null
        return true
      },
    }
  }
  const shown = { close: vi.fn() }
  const pushManager = {
    getSubscription: async () => current,
    subscribe: async () => (current = subscription()),
  }
  vi.stubGlobal('Notification', { permission, requestPermission: async () => permission })
  vi.stubGlobal('PushManager', class {})
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve({ pushManager, getNotifications: async () => [shown] }) },
  })
  return { shown, subscribed: () => current !== null, breakUnsubscribe: () => (unsubscribeFails = true) }
}

const saved = () => db.rows('push_subscriptions')

beforeEach(() => {
  signedIn.value = 'user-a'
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

  /** El navegador de user-a sigue suscrito (p. ej. su sesión caducó) y ahora entra user-b. */
  async function leftByAnotherAccount() {
    await enablePush('user-a')
    db.actAs('user-b')
  }

  it('con la suscripción de otra cuenta no figura como activado', async () => {
    await leftByAnotherAccount()
    expect(await getPushState()).toBe('off')
  })

  it('si no se puede comprobar de quién es la suscripción, no la da por apagada', async () => {
    await leftByAnotherAccount()
    db.fail(OFFLINE)
    expect(await getPushState()).toBe('on')
  })

  it('confirmado que la suscripción es de otra cuenta, la cancela en el navegador', async () => {
    const browser = fakeBrowser()
    await leftByAnotherAccount()
    expect(await getPushState()).toBe('off')
    expect(browser.subscribed()).toBe(false)
  })

  it('si el navegador no deja cancelarla, figura apagada igual', async () => {
    const browser = fakeBrowser()
    await leftByAnotherAccount()
    browser.breakUnsubscribe()
    expect(await getPushState()).toBe('off')
  })

  it.each([
    ['sin respuesta del servidor', () => db.fail(OFFLINE)],
    ['con error del servidor', () => db.fail({ code: '500', message: 'boom' })],
    ['sin sesión con la que preguntar', () => void (signedIn.value = null)],
  ])('%s no cancela la suscripción', async (_name, breakCheck) => {
    const browser = fakeBrowser()
    await leftByAnotherAccount()
    breakCheck()
    await getPushState()
    expect(browser.subscribed()).toBe(true)
  })

  it.each([
    ['se recupera mientras se pregunta', null, 'user-b'],
    ['cambia de cuenta mientras se pregunta', 'user-a', 'user-b'],
  ])('si la sesión %s, no cancela', async (_name, before, after) => {
    const browser = fakeBrowser()
    await leftByAnotherAccount()
    signedIn.value = before
    const release = db.hold()
    const state = getPushState()
    await new Promise((resolve) => setTimeout(resolve))
    signedIn.value = after
    release()
    expect(await state).toBe('on')
    expect(browser.subscribed()).toBe(true)
  })

  it('consultar el estado mientras se activa no cancela la activación', async () => {
    const browser = fakeBrowser()
    const release = db.hold()
    const activation = enablePush('user-a')
    await new Promise((resolve) => setTimeout(resolve))
    expect(browser.subscribed()).toBe(true)
    // La consulta responde antes que el guardado, que es cuando la fila aún no existe.
    const answer = db.hold()
    answer()
    const state = getPushState()
    await new Promise((resolve) => setTimeout(resolve))
    release()
    await activation
    expect(await state).toBe('on')
    expect(browser.subscribed()).toBe(true)
  })

  it('activar con la suscripción de otra cuenta la cambia por una nueva', async () => {
    await leftByAnotherAccount()
    await enablePush('user-b')
    expect(saved().at(-1)).toMatchObject({ user_id: 'user-b', endpoint: 'https://push.example/device-2' })
    expect(await getPushState()).toBe('on')
  })

  it('si la nueva tampoco se guarda, lo intenta una sola vez y no deja el navegador suscrito', async () => {
    const browser = fakeBrowser()
    await leftByAnotherAccount()
    db.seed('push_subscriptions', { id: 'other', user_id: 'user-a', endpoint: 'https://push.example/device-2' })
    await expect(enablePush('user-b')).rejects.toThrow('No pudimos activar los recordatorios')
    expect(browser.subscribed()).toBe(false)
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

describe('zona horaria', () => {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone

  it.each([[null], ['Pacific/Kiritimati']])('la guarda si el perfil tenía %s', async (before) => {
    db.reset()
    db.seed('profiles', { id: 'user-a', tz: before })
    await syncTimezone('user-a')
    expect(db.rows('profiles')[0].tz).toBe(tz)
  })
})
