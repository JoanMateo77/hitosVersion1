// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionCache } from '@/lib/sessionCache'
import '@/test/providers'
import { setAccountToConfirm } from './linkedAccount'
import { useAuth } from './useAuth'

type Listener = (event: string, session: { user: { id: string } } | null) => void

const fake = vi.hoisted(() => ({
  getSession: vi.fn(),
  listeners: new Set<Listener>(),
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: fake.getSession,
      onAuthStateChange: (listener: Listener) => {
        fake.listeners.add(listener)
        return { data: { subscription: { unsubscribe: () => fake.listeners.delete(listener) } } }
      },
    },
  },
}))

const session = { user: { id: 'user-a' } }
const other = { user: { id: 'user-b' } }
const emit = (event: string, next: typeof session | null) => act(() => fake.listeners.forEach((l) => l(event, next)))

beforeEach(() => {
  fake.listeners.clear()
  localStorage.clear()
  fake.getSession.mockResolvedValue({ data: { session }, error: null })
})

describe('useAuth', () => {
  it('recupera la sesión guardada y la suelta al cerrarse', async () => {
    const { result } = renderHook(() => useAuth())
    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.user?.id).toBe('user-a')
    emit('SIGNED_OUT', null)
    expect(result.current.user).toBeNull()
  })

  it('si leer la sesión falla, muestra el login en vez de quedarse cargando', async () => {
    fake.getSession.mockResolvedValue({ data: { session: null }, error: { message: 'corrupta' } })
    const { result } = renderHook(() => useAuth())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.user).toBeNull()
  })

  it('el enlace de recuperación pide contraseña nueva hasta completarlo', async () => {
    const { result } = renderHook(() => useAuth())
    await waitFor(() => expect(result.current.loading).toBe(false))
    emit('PASSWORD_RECOVERY', session)
    expect(result.current.recovery).toBe(true)
    act(() => result.current.clearRecovery())
    expect(result.current.recovery).toBe(false)
  })

  it('una cuenta que llegó por enlace se confirma una vez, también en otra pestaña o al recargar', async () => {
    setAccountToConfirm(true)
    const { result } = renderHook(() => useAuth())
    await waitFor(() => expect(result.current.user?.id).toBe('user-a'))
    expect(result.current.unconfirmed).toBe(true)
    act(() => result.current.confirmAccount())
    expect(result.current.unconfirmed).toBe(false)
    const reloaded = renderHook(() => useAuth())
    await waitFor(() => expect(reloaded.result.current.user?.id).toBe('user-a'))
    expect(reloaded.result.current.unconfirmed).toBe(false)
  })

  it('salir de la cuenta ajena olvida la pregunta: la siguiente entrada es propia', async () => {
    setAccountToConfirm(true)
    const { result } = renderHook(() => useAuth())
    await waitFor(() => expect(result.current.unconfirmed).toBe(true))
    emit('SIGNED_OUT', null)
    emit('SIGNED_IN', other)
    expect(result.current.unconfirmed).toBe(false)
  })

  it.each([
    ['la sesión caduca y entra otra persona', [['SIGNED_OUT', null], ['SIGNED_IN', other]]],
    ['otra pestaña cambia de cuenta', [['SIGNED_IN', other]]],
  ] as const)('si %s, la cuenta nueva nunca se pinta con datos de la anterior en memoria', async (_name, events) => {
    const seen: boolean[] = []
    const { result } = renderHook(() => {
      const auth = useAuth()
      if (auth.user?.id === 'user-b') seen.push(sessionCache.has('privado'))
      return auth
    })
    await waitFor(() => expect(result.current.loading).toBe(false))
    sessionCache.set('privado', 'meta de A')
    for (const [event, next] of events) emit(event, next)
    expect(result.current.user?.id).toBe('user-b')
    expect(seen).not.toContain(true)
  })

  it('renovar la sesión de la misma cuenta conserva los datos en memoria', async () => {
    const { result } = renderHook(() => useAuth())
    await waitFor(() => expect(result.current.loading).toBe(false))
    sessionCache.set('privado', 'meta de A')
    emit('TOKEN_REFRESHED', session)
    expect(sessionCache.has('privado')).toBe(true)
  })

  it('al desmontar deja de escuchar', () => {
    renderHook(() => useAuth()).unmount()
    expect(fake.listeners.size).toBe(0)
  })
})
