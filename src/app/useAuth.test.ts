// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '@/test/providers'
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
const emit = (event: string, next: typeof session | null) => act(() => fake.listeners.forEach((l) => l(event, next)))

beforeEach(() => {
  fake.listeners.clear()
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

  it('al desmontar deja de escuchar', () => {
    renderHook(() => useAuth()).unmount()
    expect(fake.listeners.size).toBe(0)
  })
})
