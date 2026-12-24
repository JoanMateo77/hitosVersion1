// @vitest-environment happy-dom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import { SignedInContext } from '@/app/session'
import { LoadingScreen } from '@/components/LoadingScreen'
import { saveNoteDraft } from '@/lib/noteDraft'
import { GOAL_EDIT_DRAFT_PREFIX } from '@/lib/sessionLeftovers'
import { WIZARD_DRAFT_KEY } from '@/lib/wizardDraft'

const forceSignOut = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@/services/auth', () => ({ forceSignOut }))
vi.mock('@/lib/supabase', () => ({ supabase: {}, isSupabaseConfigured: true }))
vi.mock('@/app/useAuth', () => ({
  useAuth: () => ({ user: { id: 'user-a' }, loading: false, recovery: false, clearRecovery: () => {} }),
}))
// La cuenta ya no existe en el servidor y la sesión guardada sigue vigente.
vi.mock('@/services/profile', () => ({ ensureProfile: () => Promise.reject(new Error('foreign key violation')) }))

afterEach(() => {
  cleanup()
  sessionStorage.clear()
  forceSignOut.mockClear()
})

const exit = () => screen.queryByRole<HTMLButtonElement>('button', { name: 'Cerrar sesión' })
const show = (signedIn: boolean, error?: string) =>
  render(createElement(SignedInContext, { value: signedIn ? 'user-a' : null }, createElement(LoadingScreen, { error })))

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

describe('aviso antes de cerrar sesión con textos sin guardar', () => {
  const draft = (userId: string) =>
    saveNoteDraft({ userId, noteId: null, goalId: null, title: '', body: 'pendiente', items: null })
  const prompt = () => screen.queryByRole('alertdialog')
  const choose = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

  it.each([
    ['una nota', () => void draft('user-a')],
    ['una meta a medio crear', () => sessionStorage.setItem(WIZARD_DRAFT_KEY, JSON.stringify({ title: 'Correr' }))],
    ['una meta a medio editar', () => sessionStorage.setItem(`${GOAL_EDIT_DRAFT_PREFIX}g1`, JSON.stringify({ title: 'Leer' }))],
  ])('con %s avisa, y «Volver» no cierra nada', (_name, leaveText) => {
    leaveText()
    show(true, 'Algo falló')
    fireEvent.click(exit()!)
    expect(prompt()?.textContent).toContain('se borrarán de este dispositivo')
    expect(forceSignOut).not.toHaveBeenCalled()

    choose('Volver')
    expect(prompt()).toBeNull()
    expect(forceSignOut).not.toHaveBeenCalled()
  })

  it('al confirmar, cierra', () => {
    draft('user-a')
    show(true, 'Algo falló')
    fireEvent.click(exit()!)
    choose('Cerrar sesión')
    expect(forceSignOut).toHaveBeenCalledOnce()
  })

  it.each([
    ['sin textos', () => {}],
    ['con textos de otra cuenta', () => void draft('user-b')],
    ['con el asistente sin nada escrito', () => sessionStorage.setItem(WIZARD_DRAFT_KEY, JSON.stringify({ title: '', step: 0 }))],
  ])('%s cierra directo', (_name, leaveText) => {
    leaveText()
    show(true, 'Algo falló')
    fireEvent.click(exit()!)
    expect(prompt()).toBeNull()
    expect(forceSignOut).toHaveBeenCalledOnce()
  })
})
