// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { draftMatches, loadNoteDraft, saveNoteDraft } from '@/lib/noteDraft'
import { signOut } from '@/services/auth'

vi.mock('@/lib/supabase', () => ({ supabase: { auth: { signOut: async () => ({ error: null }) } } }))

beforeEach(() => sessionStorage.clear())

describe('lo que queda en el dispositivo al cerrar sesión', () => {
  // BUG: signOut (services/auth.ts:94) no borra los borradores; quitar `.fails` al arreglarlo.
  it.fails('la siguiente cuenta no recibe la nota sin guardar de la anterior', async () => {
    saveNoteDraft({ noteId: null, goalId: null, title: 'Privado', body: 'de la cuenta A', items: null })
    await signOut()
    const draft = loadNoteDraft()
    expect(draft !== null && draftMatches(draft, null, null)).toBe(false)
  })
})
