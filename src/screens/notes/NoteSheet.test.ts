// @vitest-environment happy-dom
import { createElement } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Note, NoteItem } from '@/lib/types'
import { loadNoteDraft, saveNoteDraft, type NoteDraft } from '@/lib/noteDraft'
import { AppProviders } from '@/test/providers'
import { OFFLINE } from '@/test/fakeDb'
import { listNotes } from '@/services/notes'
import { AUTOSAVE_MS } from './useNoteSave'
import { NoteSheet } from './NoteSheet'

const db = await vi.hoisted(async () => (await import('@/test/fakeDb')).createFakeDb())
vi.mock('@/lib/supabase', () => ({ supabase: db.client }))

const BEFORE = '2026-01-01T00:00:00+00:00'
const AFTER = '2026-01-02T00:00:00+00:00'

async function seedNote(body: string, items: NoteItem[] | null = null): Promise<Note> {
  db.seed('notes', {
    id: 'n1', user_id: 'user-a', title: null, body, items, place: 'inbox', goal_id: null,
    area: null, pinned: false, archived_at: null, created_at: BEFORE, updated_at: AFTER,
  })
  return (await listNotes('user-a'))[0]
}

function leaveDraft(patch: Partial<NoteDraft>) {
  saveNoteDraft({
    userId: 'user-a', noteId: 'n1', goalId: null, title: '', body: 'texto viejo sin guardar', items: null,
    baseUpdatedAt: BEFORE, ...patch,
  })
}

function open(note: Note | null) {
  const props = { note, goals: [], onChange: () => {}, onRemove: () => {}, onClose: () => {} }
  const tree = createElement(MemoryRouter, null, createElement(AppProviders, null, createElement(NoteSheet, props)))
  return render(tree)
}

const wait = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms))
const editor = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Nota' })
/** happy-dom no propaga el disabled del fieldset a :disabled. */
const locked = () => editor().closest('fieldset')?.disabled
const button = (name: string) => screen.queryByRole<HTMLButtonElement>('button', { name })
const stored = () => db.rows('notes')[0]
const draft = () => loadNoteDraft('user-a', 'n1', null)

async function leave(view: ReturnType<typeof open>) {
  view.unmount()
  await wait()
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

describe('borrador de una nota que cambió después', () => {
  it.each([
    ['cambió en otro dispositivo', {}],
    ['no dice sobre qué versión se escribió', { baseUpdatedAt: undefined }],
  ])('si la nota %s, muestra la versión actual y no guarda nada sin elegir', async (_name, patch) => {
    const note = await seedNote('versión del otro dispositivo')
    leaveDraft(patch)
    const view = open(note)

    expect(editor().value).toBe('versión del otro dispositivo')
    expect(screen.getByRole('alert').textContent).toContain('sin guardar')
    expect(screen.getByRole('region', { name: 'Texto sin guardar' }).textContent).toContain('texto viejo sin guardar')
    expect(locked()).toBe(true)

    await wait(AUTOSAVE_MS)
    await leave(view)
    expect(stored()).toMatchObject({ body: 'versión del otro dispositivo', updated_at: AFTER })
    expect(draft()?.body).toBe('texto viejo sin guardar')
  })

  it('«Recuperar» pone ese texto en la nota, lo guarda y limpia el borrador', async () => {
    const note = await seedNote('actual')
    leaveDraft({ title: 'Idea' })
    open(note)

    fireEvent.click(button('Recuperar texto')!)
    expect(editor().value).toBe('texto viejo sin guardar')
    expect(locked()).toBe(false)
    expect(screen.queryByRole('alert')).toBeNull()

    await wait(AUTOSAVE_MS)
    expect(stored()).toMatchObject({ title: 'Idea', body: 'texto viejo sin guardar' })
    expect(draft()).toBeNull()
  })

  it('«Descartarlo» borra el borrador y deja la versión actual editable', async () => {
    const note = await seedNote('actual')
    leaveDraft({})
    open(note)

    fireEvent.click(button('Descartarlo')!)
    expect(draft()).toBeNull()
    expect(editor().value).toBe('actual')
    expect(locked()).toBe(false)
    expect(stored().body).toBe('actual')
  })

  it('lo recuperado que tampoco se puede guardar vuelve solo la próxima vez', async () => {
    const note = await seedNote('actual')
    leaveDraft({})
    const view = open(note)
    fireEvent.click(button('Recuperar texto')!)
    db.fail(OFFLINE)
    await leave(view)

    expect(draft()).toMatchObject({ body: 'texto viejo sin guardar', baseUpdatedAt: AFTER })
    db.fail(null)
    open(note)
    expect(editor().value).toBe('texto viejo sin guardar')
    expect(button('Recuperar texto')).toBeNull()
  })

  it('de una lista muestra sus elementos, con lo marcado', async () => {
    const note = await seedNote('', [{ text: 'pan', done: false }])
    leaveDraft({ body: '', items: [{ text: 'leche', done: true }] })
    open(note)
    expect(screen.getByRole('region', { name: 'Texto sin guardar' }).textContent).toContain('✓ leche')
  })
})

describe('borrador de una nota que no cambió', () => {
  it('se retoma solo, como antes', async () => {
    const note = await seedNote('actual')
    leaveDraft({ baseUpdatedAt: AFTER })
    open(note)
    expect(editor().value).toBe('texto viejo sin guardar')
    expect(button('Recuperar texto')).toBeNull()
  })

  it('si el texto ya llegó a la base, no hay nada que preguntar', async () => {
    const note = await seedNote('', [{ done: false, text: 'pan' }])
    leaveDraft({ body: '', items: [{ text: 'pan', done: false }] })
    const view = open(note)
    expect(button('Recuperar texto')).toBeNull()
    await leave(view)
    expect(draft()).toBeNull()
  })
})

describe('nota nueva con otra todavía enviándose', () => {
  const write = (value: string) => fireEvent.change(editor(), { target: { value } })
  const bodies = () => db.rows('notes').map((n) => n.body)

  it('no ofrece el texto que va en camino, y quedan las dos notas', async () => {
    const release = db.hold()
    const first = open(null)
    write('PRIMERA')
    await leave(first)

    const second = open(null)
    expect(editor().value).toBe('')
    write('SEGUNDA')
    await leave(second)
    release()
    await wait()
    expect(bodies().sort()).toEqual(['PRIMERA', 'SEGUNDA'])
  })

  it('si aquel envío falló, sí lo ofrece', async () => {
    db.fail(OFFLINE)
    const first = open(null)
    write('PRIMERA')
    await leave(first)

    open(null)
    expect(editor().value).toBe('PRIMERA')
  })
})
