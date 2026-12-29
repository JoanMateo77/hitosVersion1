// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuth } from '@/app/useAuth'
import { loadNoteDraft, NOTE_DRAFT_KEY, saveNoteDraft, type NoteDraft } from '@/lib/noteDraft'
import { claimSessionData } from '@/lib/sessionLeftovers'
import { forceSignOut, signOut } from '@/services/auth'
import { PRIVACY } from '@/content/legal'

type Listener = (event: string, session: { user: { id: string } } | null) => void

const removeDevicePush = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@/lib/push', () => ({ removeDevicePush }))

const fake = vi.hoisted(() => ({
  signOutError: null as { message: string } | null,
  user: 'user-a',
  listeners: new Set<Listener>(),
}))
vi.mock('@/lib/supabase', () => ({
  AUTH_STORAGE_KEY: 'sb-test-auth-token',
  supabase: {
    auth: {
      signOut: async () => ({ error: fake.signOutError }),
      getSession: async () => ({ data: { session: { user: { id: fake.user } } }, error: null }),
      onAuthStateChange: (listener: Listener) => {
        fake.listeners.add(listener)
        return { data: { subscription: { unsubscribe: () => fake.listeners.delete(listener) } } }
      },
    },
  },
}))

const note = (userId: string | null, body: string): NoteDraft => ({
  userId,
  noteId: null,
  goalId: null,
  title: 'Privado',
  body,
  items: null,
})

const ACCOUNT_SESSION = [
  'logralo.wizard-draft-v2',
  'logralo.goal-edit.g1',
  'logralo.event-edit.new-2026-01-01',
  'logralo.coach-nudge.g1.2026-01-01',
  'logralo:onboarding-goto-wizard',
  'logralo.backfill-v1',
]
const DEVICE_LOCAL = ['hito-theme', 'logralo-learn-mode', 'logralo.dayplan.auto', 'logralo.tour.organizar-ia', 'hito.hint.x']

function leaveAccountData() {
  for (const key of ACCOUNT_SESSION) sessionStorage.setItem(key, `de A: ${key}`)
  localStorage.setItem('logralo-learn-read', '["leccion-1"]')
}
const sessionValues = () => ACCOUNT_SESSION.map((key) => sessionStorage.getItem(key))

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  fake.listeners.clear()
  removeDevicePush.mockClear()
  fake.signOutError = null
  fake.user = 'user-a'
})

describe('lo que queda en el dispositivo al cerrar sesión', () => {
  it('la siguiente cuenta no recibe la nota sin guardar de la anterior', async () => {
    claimSessionData('user-a')
    saveNoteDraft(note('user-a', 'de la cuenta A'))
    await signOut()
    claimSessionData('user-b')
    expect(loadNoteDraft('user-b', null, null)).toBeNull()
    expect(sessionStorage.getItem(NOTE_DRAFT_KEY)).toBeNull()
  })

  it('borra los datos de la cuenta y conserva las preferencias del dispositivo', async () => {
    claimSessionData('user-a')
    leaveAccountData()
    for (const key of DEVICE_LOCAL) localStorage.setItem(key, 'preferencia')
    await signOut()
    expect(sessionValues()).toEqual(ACCOUNT_SESSION.map(() => null))
    expect(localStorage.getItem('logralo-learn-read')).toBeNull()
    expect(DEVICE_LOCAL.map((key) => localStorage.getItem(key))).toEqual(DEVICE_LOCAL.map(() => 'preferencia'))
  })

  it('si cerrar sesión falla, la persona sigue dentro y no pierde sus borradores', async () => {
    claimSessionData('user-a')
    leaveAccountData()
    saveNoteDraft(note('user-a', 'pendiente'))
    fake.signOutError = { message: 'Failed to fetch' }
    await expect(signOut()).rejects.toThrow()
    expect(sessionValues()).not.toContain(null)
    expect(loadNoteDraft('user-a', null, null)?.body).toBe('pendiente')
  })
})

describe('salida forzada sin respuesta del servidor', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('el borrador se conserva para su cuenta y la siguiente no lo ve', async () => {
    const replace = vi.fn()
    vi.stubGlobal('location', { replace })
    claimSessionData('user-a')
    saveNoteDraft(note('user-a', 'pendiente'))
    fake.signOutError = { message: 'Failed to fetch' }

    await forceSignOut()
    expect(replace).toHaveBeenCalledWith('/')
    claimSessionData('user-b')
    expect(loadNoteDraft('user-b', null, null)).toBeNull()
    claimSessionData('user-a')
    expect(loadNoteDraft('user-a', null, null)?.body).toBe('pendiente')
  })
})

describe('sesión caducada o cambio de cuenta sin cerrar sesión', () => {
  it('otra cuenta no ve nada y la dueña lo recupera al volver a entrar', () => {
    claimSessionData('user-a')
    leaveAccountData()
    saveNoteDraft(note('user-a', 'de la cuenta A'))

    expect(claimSessionData('user-b')).toBe(true)
    expect(sessionValues()).toEqual(ACCOUNT_SESSION.map(() => null))
    expect(localStorage.getItem('logralo-learn-read')).toBeNull()
    expect(loadNoteDraft('user-b', null, null)).toBeNull()
    saveNoteDraft(note('user-b', 'de la cuenta B'))

    claimSessionData('user-a')
    expect(sessionValues()).toEqual(ACCOUNT_SESSION.map((key) => `de A: ${key}`))
    expect(localStorage.getItem('logralo-learn-read')).toBe('["leccion-1"]')
    expect(loadNoteDraft('user-a', null, null)?.body).toBe('de la cuenta A')
  })

  it('volver a entrar con la misma cuenta lo deja todo como estaba', () => {
    claimSessionData('user-a')
    leaveAccountData()
    expect(claimSessionData('user-a')).toBe(false)
    expect(sessionValues()).not.toContain(null)
  })

  it('que otra cuenta cierre sesión no borra lo pendiente de la primera', async () => {
    claimSessionData('user-a')
    leaveAccountData()
    saveNoteDraft(note('user-a', 'de la cuenta A'))
    claimSessionData('user-b')
    await signOut()
    claimSessionData('user-a')
    expect(sessionValues()).not.toContain(null)
    expect(loadNoteDraft('user-a', null, null)?.body).toBe('de la cuenta A')
  })

  it('un borrador sin dueño (formato anterior) queda para la cuenta con sesión', () => {
    const legacy: Partial<NoteDraft> = note(null, 'de antes')
    delete legacy.userId
    sessionStorage.setItem(NOTE_DRAFT_KEY, JSON.stringify(legacy))
    claimSessionData('user-a')
    expect(loadNoteDraft('user-a', null, null)?.body).toBe('de antes')
    expect(loadNoteDraft('user-b', null, null)).toBeNull()
  })

  it('useAuth aparta los datos ajenos antes de entregar la cuenta', async () => {
    claimSessionData('user-a')
    leaveAccountData()
    fake.user = 'user-b'
    const { result } = renderHook(() => useAuth())
    await waitFor(() => expect(result.current.user?.id).toBe('user-b'))
    expect(sessionValues()).toEqual(ACCOUNT_SESSION.map(() => null))
    expect(removeDevicePush).toHaveBeenCalledTimes(1)
    act(() => fake.listeners.forEach((l) => l('SIGNED_IN', { user: { id: 'user-a' } })))
    expect(sessionValues()).not.toContain(null)
  })
})

describe('avisos al cambiar de cuenta', () => {
  it('una pestaña de A que despierta cuando el dispositivo ya es de B no le apaga los avisos', () => {
    claimSessionData('user-a')
    const sleeping = { ...sessionStorage }
    claimSessionData('user-b')
    for (const [key, value] of Object.entries(sleeping)) sessionStorage.setItem(key, value)

    expect(claimSessionData('user-b')).toBe(false)
  })
})

describe('sin espacio para apartar lo de la cuenta anterior', () => {
  afterEach(() => vi.restoreAllMocks())

  function fillStorage() {
    const write = localStorage.setItem.bind(localStorage)
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === 'logralo.data-stash') throw new DOMException('lleno', 'QuotaExceededError')
      write(key, value)
    })
  }

  it('la cuenta nueva queda como dueña: la anterior no ve después sus lecturas', () => {
    claimSessionData('user-a')
    leaveAccountData()
    fillStorage()

    claimSessionData('user-b')
    localStorage.setItem('logralo-learn-read', '["de-b"]')
    vi.restoreAllMocks()
    claimSessionData('user-a')

    expect(localStorage.getItem('logralo-learn-read')).toBeNull()
  })

  it('igual avisa que el dispositivo era de otra cuenta', () => {
    claimSessionData('user-a')
    leaveAccountData()
    fillStorage()
    expect(claimSessionData('user-b')).toBe(true)
  })
})

it('la política no promete borrar los borradores que viven en otras pestañas', () => {
  const text = PRIVACY.sections.flatMap((section) => section.paragraphs ?? []).join(' ')
  expect(text).toContain('Los borradores de otras pestañas abiertas no se borran: quedan apartados')
  expect(text).not.toContain('borra de ese dispositivo los borradores de tu cuenta')
})
