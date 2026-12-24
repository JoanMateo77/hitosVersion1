// @vitest-environment happy-dom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import { SignedInContext } from '@/app/session'
import { LoadingScreen } from '@/components/LoadingScreen'

const forceSignOut = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@/services/auth', () => ({ forceSignOut }))
vi.mock('@/lib/supabase', () => ({ supabase: {}, isSupabaseConfigured: true }))
vi.mock('@/app/useAuth', () => ({
  useAuth: () => ({ user: { id: 'user-a' }, loading: false, recovery: false, clearRecovery: () => {} }),
}))
// La cuenta ya no existe en el servidor y la sesión guardada sigue vigente.
vi.mock('@/services/profile', () => ({ ensureProfile: () => Promise.reject(new Error('foreign key violation')) }))

afterEach(cleanup)

const exit = () => screen.queryByRole<HTMLButtonElement>('button', { name: 'Cerrar sesión' })
const show = (signedIn: boolean, error?: string) =>
  render(createElement(SignedInContext, { value: signedIn }, createElement(LoadingScreen, { error })))

describe('salida de la pantalla de error', () => {
  it('si no se pudo cargar el perfil, deja cerrar sesión además de reintentar', async () => {
    render(createElement(MemoryRouter, null, createElement(App)))
    await waitFor(() => expect(exit()).not.toBeNull())
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy()

    fireEvent.click(exit()!)
    expect(forceSignOut).toHaveBeenCalledOnce()
  })

  it.each([
    ['sin sesión', false, 'Algo falló'],
    ['mientras carga', true, undefined],
  ])('%s no ofrece cerrar sesión', (_name, signedIn, error) => {
    show(signedIn, error)
    expect(exit()).toBeNull()
  })
})
