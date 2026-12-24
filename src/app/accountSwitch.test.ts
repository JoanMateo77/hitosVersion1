// @vitest-environment happy-dom
import { createElement, useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import App from '@/App'
import { useSession } from '@/app/session'

const auth = vi.hoisted(() => ({ userId: 'user-a' }))
vi.mock('@/lib/supabase', () => ({ supabase: {}, isSupabaseConfigured: true }))
vi.mock('@/app/useAuth', () => ({
  useAuth: () => ({ user: { id: auth.userId }, loading: false, recovery: false, clearRecovery: () => {} }),
}))
vi.mock('@/services/profile', () => ({ ensureProfile: async () => ({ onboardedAt: null }) }))
// Recuerda con qué cuenta se montó, como hace cualquier hoja con texto a medio escribir.
vi.mock('@/screens/Onboarding', () => ({
  Onboarding: () => {
    const [mountedFor] = useState(useSession().userId)
    return createElement('p', null, `montada para ${mountedFor}`)
  },
}))

const app = () => createElement(MemoryRouter, { initialEntries: ['/onboarding'] }, createElement(App))

describe('cambio de cuenta sin pasar por el login', () => {
  it('vuelve a montar las pantallas: nada de lo escrito pasa a la otra cuenta', async () => {
    const view = render(app())
    await waitFor(() => expect(view.container.textContent).toContain('montada para user-a'))
    auth.userId = 'user-b'
    view.rerender(app())
    await waitFor(() => expect(view.container.textContent).toContain('montada para user-b'))
  })
})
