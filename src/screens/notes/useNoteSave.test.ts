// @vitest-environment happy-dom
import { createElement, StrictMode, type ReactNode } from 'react'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Note } from '@/lib/types'
import { NOTE_DRAFT_KEY, loadNoteDraft, saveNoteDraft } from '@/lib/noteDraft'
import { AppProviders, toastText } from '@/test/providers'
import { OFFLINE } from '@/test/fakeDb'
import { listNotes } from '@/services/notes'
import { AUTOSAVE_MS, useNoteSave, type Written } from './useNoteSave'

const db = await vi.hoisted(async () => (await import('@/test/fakeDb')).createFakeDb())
vi.mock('@/lib/supabase', () => ({ supabase: db.client }))

const text = (body: string, title = ''): Written => ({ title, body, items: null })
const onChange = vi.fn()
const onRemove = vi.fn()

function open({
  note = null as Note | null,
  written = text(note?.body ?? '', note?.title ?? ''),
  recovered = false,
  draftId = undefined as string | undefined,
  wrapper = AppProviders,
} = {}) {
  return renderHook(
    (props: { written: Written }) =>
      useNoteSave({ note, newGoalId: null, recovered, draftId, written: props.written, onChange, onRemove }),
    { initialProps: { written }, wrapper },
  )
}

const wait = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms))
const bodies = () => db.rows('notes').map((n) => n.body)

async function seedNote(body: string): Promise<Note> {
  db.seed('notes', {
    id: 'n1', user_id: 'user-a', title: null, body, items: null, place: 'inbox', goal_id: null,
    area: null, pinned: false, archived_at: null,
    created_at: '2025-12-01T00:00:00Z', updated_at: '2025-12-01T00:00:00Z',
  })
  return (await listNotes('user-a'))[0]
}

function setVisibility(state: 'hidden' | 'visible') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
}

beforeEach(() => {
  vi.useFakeTimers()
  db.reset()
  sessionStorage.clear()
  onChange.mockClear()
  onRemove.mockClear()
})

afterEach(async () => {
  // Desmontar aquí y vaciar la fila: el guardado al salir no debe caer en el test siguiente.
  cleanup()
  await vi.runAllTimersAsync()
  setVisibility('visible')
  vi.useRealTimers()
})

describe('guardado automático', () => {
  it('crea la nota al dejar de escribir y después actualiza la misma', async () => {
    const sheet = open()
    sheet.rerender({ written: text('Comprar') })
    await wait(AUTOSAVE_MS - 1)
    expect(bodies()).toEqual([])
    await wait(1)
    expect(bodies()).toEqual(['Comprar'])
    expect(sheet.result.current.status).toBe('saved')

    sheet.rerender({ written: text('Comprar pan') })
    await wait(AUTOSAVE_MS)
    expect(bodies()).toEqual(['Comprar pan'])
  })

  it('dos guardados seguidos con el primero en vuelo no crean la nota dos veces', async () => {
    const sheet = open()
    const release = db.hold()
    sheet.rerender({ written: text('uno') })
    await wait(AUTOSAVE_MS)
    sheet.rerender({ written: text('uno dos') })
    await wait(AUTOSAVE_MS)
    release()
    await wait()
    expect(bodies()).toEqual(['uno dos'])
  })

  it('guarda sin esperar cuando la app pasa a segundo plano', async () => {
    const sheet = open()
    sheet.rerender({ written: text('antes de cerrar') })
    setVisibility('hidden')
    await wait()
    expect(bodies()).toEqual(['antes de cerrar'])
  })

  it('abrir y cerrar una lista no la reescribe aunque la base devuelva las claves en otro orden', async () => {
    const note: Note = { ...(await seedNote('')), items: [{ done: false, text: 'pan' }] }
    const sheet = open({ note, written: { title: '', body: '', items: [{ text: 'pan', done: false }] } })
    sheet.unmount()
    await wait()
    expect(db.rows('notes')[0].updated_at).toBe(note.updatedAt)
  })

  it('abrir y cerrar sin escribir no toca la nota', async () => {
    const note = await seedNote('intacta')
    const sheet = open({ note })
    sheet.unmount()
    await wait(AUTOSAVE_MS)
    expect(db.rows('notes')[0]).toMatchObject({ body: 'intacta', updated_at: note.updatedAt })
  })
})

describe('al salir de la hoja', () => {
  it('salir antes del guardado automático (atrás de Android) no pierde lo escrito', async () => {
    const sheet = open({ note: await seedNote('viejo') })
    sheet.rerender({ written: text('nuevo') })
    sheet.unmount()
    await wait()
    expect(bodies()).toEqual(['nuevo'])
  })

  it('una nota nueva en blanco no se crea', async () => {
    const sheet = open()
    sheet.rerender({ written: text('   ') })
    sheet.unmount()
    await wait(AUTOSAVE_MS)
    expect(bodies()).toEqual([])
  })

  it('una nota creada aquí que se vacía se elimina', async () => {
    const sheet = open()
    sheet.rerender({ written: text('borrador') })
    await wait(AUTOSAVE_MS)
    sheet.rerender({ written: text('') })
    sheet.unmount()
    await wait()
    expect(bodies()).toEqual([])
    expect(onRemove).toHaveBeenCalledTimes(1)
  })

  it('el desmontaje de prueba de StrictMode no crea la nota rescatada al abrirla', async () => {
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(StrictMode, null, createElement(AppProviders, null, children))
    open({ written: text('rescatado'), recovered: true, wrapper })
    await wait(AUTOSAVE_MS)
    expect(bodies()).toEqual([])
  })
})

describe('sin conexión', () => {
  it('si el guardado falla, lo escrito queda rescatado y se limpia al volver la red', async () => {
    const sheet = open()
    db.fail(OFFLINE)
    sheet.rerender({ written: text('en el metro', 'Idea') })
    await wait(AUTOSAVE_MS)
    expect(sheet.result.current.status).toBe('error')
    expect(loadNoteDraft('user-a', null, null)).toMatchObject({ noteId: null, title: 'Idea', body: 'en el metro' })

    db.fail(null)
    sheet.rerender({ written: text('en el metro, parada 3', 'Idea') })
    await wait(AUTOSAVE_MS)
    expect(bodies()).toEqual(['en el metro, parada 3'])
    expect(sessionStorage.getItem(NOTE_DRAFT_KEY)).toBeNull()
  })

  it('cerrar sin red avisa y conserva el texto de la nota existente', async () => {
    const sheet = open({ note: await seedNote('viejo') })
    db.fail(OFFLINE)
    const view = renderHook(() => null, { wrapper: AppProviders })
    sheet.rerender({ written: text('cambio sin red') })
    act(() => sheet.result.current.leave())
    await wait()
    expect(loadNoteDraft('user-a', 'n1', null)).toMatchObject({ noteId: 'n1', body: 'cambio sin red' })
    expect(toastText()).toContain('No pudimos guardar la nota')
    view.unmount()
  })

  it('guardar otra nota no borra el rescate pendiente de la primera', async () => {
    saveNoteDraft({ userId: 'user-a', noteId: 'otra', goalId: null, title: '', body: 'pendiente', items: null })
    const sheet = open()
    sheet.rerender({ written: text('segunda') })
    await wait(AUTOSAVE_MS)
    expect(loadNoteDraft('user-a', 'otra', null)).toMatchObject({ noteId: 'otra', body: 'pendiente' })
  })

  it('dos notas que fallan sin red conservan las dos', async () => {
    const note = await seedNote('viejo')
    db.fail(OFFLINE)
    const first = open({ note })
    first.rerender({ written: text('cambio en la primera') })
    first.unmount()
    await wait()
    const second = open()
    second.rerender({ written: text('nota nueva') })
    second.unmount()
    await wait()
    expect(sessionStorage.getItem(NOTE_DRAFT_KEY)).toContain('cambio en la primera')
  })

  it('dos notas nuevas del mismo destino que fallan a la vez se recuperan una tras otra', async () => {
    db.fail(OFFLINE)
    const first = open()
    const second = open()
    first.rerender({ written: text('primera idea') })
    second.rerender({ written: text('segunda idea') })
    await wait(AUTOSAVE_MS)
    first.unmount()
    second.unmount()
    await wait()

    const latest = loadNoteDraft('user-a', null, null)!
    expect(latest.body).toBe('segunda idea')

    db.fail(null)
    open({ written: text(latest.body), recovered: true, draftId: latest.draftId }).unmount()
    await wait()
    expect(loadNoteDraft('user-a', null, null)?.body).toBe('primera idea')
  })

  it('volver al texto ya guardado descarta el rescate que quedó obsoleto', async () => {
    const sheet = open({ note: await seedNote('viejo') })
    db.fail(OFFLINE)
    sheet.rerender({ written: text('cambio') })
    await wait(AUTOSAVE_MS)
    sheet.rerender({ written: text('viejo') })
    sheet.unmount()
    await wait()
    expect(loadNoteDraft('user-a', 'n1', null)).toBeNull()
  })

  it('si tampoco se puede rescatar, el aviso no promete recuperar la nota', async () => {
    const full = () => {
      throw new Error('QuotaExceededError')
    }
    vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: full, removeItem: () => {} })
    const sheet = open()
    const view = renderHook(() => null, { wrapper: AppProviders })
    db.fail(OFFLINE)
    sheet.rerender({ written: text('sin sitio') })
    act(() => sheet.result.current.leave())
    await wait()
    expect(toastText()).toContain('No pudimos guardar la nota')
    expect(toastText()).not.toContain('recuperamos')
    vi.unstubAllGlobals()
    view.unmount()
  })
})
