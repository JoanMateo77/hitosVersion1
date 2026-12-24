// @vitest-environment happy-dom
import { createElement, type ReactElement } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadNoteDraft, NOTE_DRAFT_KEY, saveNoteDraft, type NoteDraft } from '@/lib/noteDraft'
import { AppProviders, toastText } from '@/test/providers'
import { OFFLINE } from '@/test/fakeDb'
import { Notes } from '@/screens/Notes'
import { GoalNotes } from './GoalNotes'

const db = await vi.hoisted(async () => (await import('@/test/fakeDb')).createFakeDb())
vi.mock('@/lib/supabase', () => ({ supabase: db.client }))

const show = (element: ReactElement, path = '/notas') =>
  render(createElement(MemoryRouter, { initialEntries: [path] }, createElement(AppProviders, null, element)))
const wait = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms))
const button = (name: string) => screen.queryByRole<HTMLButtonElement>('button', { name })
const offer = () => screen.queryByRole('region', { name: 'Texto sin guardar' })
const editor = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Nota' })

function seedGoal(id: string) {
  db.seed('goals', { id, user_id: 'user-a', title: `Meta ${id}`, area: 'otra', status: 'active' })
}

function seedNote(id: string, goalId: string | null = null) {
  db.seed('notes', {
    id, user_id: 'user-a', title: null, body: `cuerpo de ${id}`, items: null, place: goalId ? 'goal' : 'inbox',
    goal_id: goalId, area: null, pinned: false, archived_at: null,
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  })
}

function leaveDraft(patch: Partial<NoteDraft> = {}) {
  saveNoteDraft({
    userId: 'user-a', noteId: 'gone', goalId: null, title: '', body: 'texto rescatado', items: null,
    baseUpdatedAt: '2026-01-01T00:00:00Z', ...patch,
  })
}

/** Cierra la hoja con «Listo» y deja terminar la animación y el guardado. */
async function done() {
  fireEvent.click(button('Listo')!)
  await wait(1000)
}

beforeEach(() => {
  vi.useFakeTimers()
  db.reset()
  sessionStorage.clear()
})

afterEach(async () => {
  cleanup()
  await vi.runAllTimersAsync()
  vi.useRealTimers()
})

describe('texto de una nota eliminada en otro dispositivo', () => {
  it('se ofrece en Notas y «Recuperar» lo guarda como nota nueva de la misma meta', async () => {
    seedGoal('g1')
    leaveDraft({ goalId: 'g1' })
    show(createElement(Notes))
    await wait()
    expect(offer()?.textContent).toContain('texto rescatado')

    fireEvent.click(button('Recuperar texto')!)
    expect(editor().value).toBe('texto rescatado')
    await done()
    expect(db.rows('notes')).toMatchObject([{ body: 'texto rescatado', goal_id: 'g1' }])
    expect(sessionStorage.getItem(NOTE_DRAFT_KEY)).toBeNull()
    expect(offer()).toBeNull()
  })

  it('si la meta tampoco existe, la nota nueva va a la bandeja', async () => {
    leaveDraft({ goalId: 'borrada' })
    show(createElement(Notes))
    await wait()
    fireEvent.click(button('Recuperar texto')!)
    await done()
    expect(db.rows('notes')).toMatchObject([{ body: 'texto rescatado', goal_id: null }])
  })

  it('la meta solo ofrece las suyas', async () => {
    seedGoal('g1')
    leaveDraft({ goalId: 'g2', body: 'de otra meta' })
    leaveDraft({ noteId: 'gone-2', goalId: 'g1' })
    show(createElement(GoalNotes, { goalId: 'g1' }))
    await wait()
    expect(offer()?.textContent).toBe('texto rescatado')

    fireEvent.click(button('Recuperar texto')!)
    await done()
    expect(db.rows('notes')).toMatchObject([{ body: 'texto rescatado', goal_id: 'g1' }])
  })

  it('«Descartarlo» borra el borrador', async () => {
    leaveDraft()
    show(createElement(Notes))
    await wait()
    fireEvent.click(button('Descartarlo')!)
    expect(offer()).toBeNull()
    expect(sessionStorage.getItem(NOTE_DRAFT_KEY)).toBeNull()
  })

  it('si la nota sigue existiendo, no se ofrece nada', async () => {
    seedNote('n1')
    leaveDraft({ noteId: 'n1' })
    show(createElement(Notes))
    await wait()
    expect(offer()).toBeNull()
  })

  it('sin sesión no se da ninguna por eliminada', async () => {
    leaveDraft()
    db.signedInAs(null)
    show(createElement(Notes))
    await wait()
    expect(offer()).toBeNull()
  })

  it('si las notas no se pudieron cargar, no se da ninguna por eliminada', async () => {
    leaveDraft()
    db.fail(OFFLINE)
    show(createElement(Notes))
    await wait()
    expect(offer()).toBeNull()
    expect(loadNoteDraft('user-a', 'gone', null)?.body).toBe('texto rescatado')
  })

  it('si la eliminan mientras se edita, al cerrar avisa y lo ofrece', async () => {
    seedGoal('g1')
    seedNote('n1', 'g1')
    show(createElement(Notes), '/notas?vista=goals')
    await wait()
    fireEvent.click(screen.getByText('cuerpo de n1'))
    fireEvent.change(editor(), { target: { value: 'escrito después del borrado' } })
    db.rows('notes').splice(0)
    await done()

    expect(toastText()).toContain('se eliminó en otro dispositivo')
    expect(offer()?.textContent).toBe('escrito después del borrado')
    expect(loadNoteDraft('user-a', 'n1', null)?.goalId).toBe('g1')
  })
})

describe('borrador de «nota nueva» cuya nota ya está en la lista', () => {
  const ID = 'n-creada'
  const left = (body: string) => leaveDraft({ noteId: null, draftId: ID, body, baseUpdatedAt: undefined })
  async function load() {
    show(createElement(Notes))
    await wait()
  }

  it('si dicen lo mismo, se limpia', async () => {
    seedNote(ID)
    left(`cuerpo de ${ID}`)
    await load()
    expect(sessionStorage.getItem(NOTE_DRAFT_KEY)).toBeNull()
  })

  it('si no, pasa a ser el borrador de esa nota', async () => {
    seedNote(ID)
    left('lo que seguía escribiendo')
    await load()
    expect(loadNoteDraft('user-a', null, null)).toBeNull()

    fireEvent.click(screen.getByText(`cuerpo de ${ID}`))
    expect(editor().value).toBe('lo que seguía escribiendo')
    await done()
    expect(db.rows('notes')).toMatchObject([{ id: ID, body: 'lo que seguía escribiendo' }])
  })

  it('el de la hoja que ya está abierta se deja como está', async () => {
    seedNote(ID)
    left('lo que seguía escribiendo')
    show(createElement(Notes), '/notas?nueva=nota')
    await wait()

    expect(editor().value).toBe('lo que seguía escribiendo')
    expect(loadNoteDraft('user-a', null, null)?.body).toBe('lo que seguía escribiendo')
    expect(loadNoteDraft('user-a', ID, null)).toBeNull()
  })

  it('y si la nota se editó después, la persona elige', async () => {
    seedNote(ID)
    db.rows('notes')[0].updated_at = '2026-02-01T00:00:00Z'
    left('lo que seguía escribiendo')
    await load()

    fireEvent.click(screen.getByText(`cuerpo de ${ID}`))
    expect(editor().value).toBe(`cuerpo de ${ID}`)
    expect(offer()?.textContent).toBe('lo que seguía escribiendo')
  })
})
