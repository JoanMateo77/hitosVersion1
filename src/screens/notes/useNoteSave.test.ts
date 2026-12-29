// @vitest-environment happy-dom
import { createElement, StrictMode, type ReactNode } from 'react'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Note } from '@/lib/types'
import { NOTE_DRAFT_KEY, loadNoteDraft, saveNoteDraft } from '@/lib/noteDraft'
import type { SessionValue } from '@/app/session'
import { AppProviders, toastText } from '@/test/providers'
import { OFFLINE } from '@/test/fakeDb'
import { listNotes } from '@/services/notes'
import { AUTOSAVE_MS, isOutdatedDraft, useNoteSave, type Written } from './useNoteSave'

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
  useSave = useNoteSave,
} = {}) {
  return renderHook(
    (props: { written: Written }) =>
      useSave({ note, newGoalId: null, recovered, draftId, written: props.written, onChange, onRemove }),
    { initialProps: { written }, wrapper },
  )
}

/** Como recargar la página: módulos nuevos, sin nada en camino; sessionStorage y la base siguen. */
async function reload() {
  vi.resetModules()
  const [hook, { SessionProvider }, { ToastProvider }] = await Promise.all([
    import('./useNoteSave'),
    import('@/app/session'),
    import('@/app/toast'),
  ])
  const session = { userId: 'user-a' } as SessionValue
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(SessionProvider, { value: session }, createElement(ToastProvider, null, children))
  return { useSave: hook.useNoteSave, wrapper }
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

  it('tras un envío fallido, volver al texto anterior se conserva hasta confirmarlo', async () => {
    const sheet = open({ note: await seedNote('viejo') })
    db.fail(OFFLINE)
    sheet.rerender({ written: text('cambio') })
    await wait(AUTOSAVE_MS)
    sheet.rerender({ written: text('viejo') })
    sheet.unmount()
    await wait()
    expect(loadNoteDraft('user-a', 'n1', null)?.body).toBe('viejo')
  })

  it.each([
    ['al guardar solo', async (sheet: ReturnType<typeof open>) => {
      await wait(AUTOSAVE_MS)
      sheet.unmount()
    }],
    ['al salir enseguida', async (sheet: ReturnType<typeof open>) => sheet.unmount()],
  ])('si la respuesta se perdió pero llegó, volver al texto original se envía %s', async (_name, finish) => {
    const sheet = open({ note: await seedNote('viejo') })
    db.fail(OFFLINE)
    sheet.rerender({ written: text('intermedio') })
    await wait(AUTOSAVE_MS)
    Object.assign(db.rows('notes')[0], { body: 'intermedio', updated_at: '2026-02-01T00:00:00Z' })

    db.fail(null)
    sheet.rerender({ written: text('viejo') })
    await finish(sheet)
    await wait()
    expect(bodies()).toEqual(['viejo'])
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

describe('con la red colgada', () => {
  /** Escribe y deja pasar el guardado automático. */
  async function type(sheet: ReturnType<typeof open>, body: string) {
    sheet.rerender({ written: text(body) })
    await wait(AUTOSAVE_MS)
  }
  const draft = () => loadNoteDraft('user-a', 'n1', null)

  it('lo escrito queda guardado en la pestaña antes de que el servidor responda', async () => {
    const sheet = open({ note: await seedNote('viejo') })
    const release = db.hold()
    await type(sheet, 'sin respuesta')
    expect(draft()).toMatchObject({ noteId: 'n1', body: 'sin respuesta' })

    release()
    await wait()
    expect(draft()).toBeNull()
  })

  it('una nota nueva también, y al confirmarse no queda borrador', async () => {
    const sheet = open()
    const release = db.hold()
    await type(sheet, 'idea')
    expect(loadNoteDraft('user-a', null, null)?.body).toBe('idea')

    release()
    await wait()
    expect(sessionStorage.getItem(NOTE_DRAFT_KEY)).toBeNull()
  })

  it('abrir y cerrar sin escribir no deja borrador', async () => {
    const sheet = open({ note: await seedNote('intacta') })
    db.hold()
    sheet.unmount()
    await wait()
    expect(sessionStorage.getItem(NOTE_DRAFT_KEY)).toBeNull()
  })

  it('un guardado viejo que confirma tarde no borra el texto más nuevo ni lo deja en conflicto', async () => {
    const sheet = open({ note: await seedNote('viejo') })
    const first = db.hold()
    await type(sheet, 'uno')
    const second = db.hold()
    await type(sheet, 'uno dos')

    first()
    await wait()
    expect(draft()?.body).toBe('uno dos')
    expect(isOutdatedDraft(draft()!, (await listNotesNow())[0])).toBe(false)

    second()
    await wait()
    expect(draft()).toBeNull()
  })

  /** La base ya aplicó el guardado, pero la respuesta no llega antes de recargar. */
  function applied(body: string) {
    Object.assign(db.rows('notes')[0], { body, updated_at: '2026-02-01T00:00:00Z' })
  }
  async function listNotesNow(): Promise<Note[]> {
    db.hold()()
    return listNotes('user-a')
  }

  it('si el guardado en vuelo sí llegó, recargar no pide elegir entre dos textos', async () => {
    const sheet = open({ note: await seedNote('viejo') })
    db.hold()
    await type(sheet, 'uno')
    await type(sheet, 'uno dos')
    applied('uno')
    expect(isOutdatedDraft(draft()!, (await listNotesNow())[0])).toBe(false)
  })

  it('tras perderse una respuesta, seguir escribiendo no lleva a elegir entre dos textos', async () => {
    const sheet = open({ note: await seedNote('viejo') })
    db.fail(OFFLINE)
    await type(sheet, 'uno')
    applied('uno')
    await type(sheet, 'uno dos')
    await type(sheet, 'uno dos tres')

    db.fail(null)
    expect(isOutdatedDraft(draft()!, (await listNotesNow())[0])).toBe(false)
  })

  it('el guardado de una hoja ya cerrada no borra lo escrito al reabrir la nota', async () => {
    const note = await seedNote('viejo')
    const sheet = open({ note })
    const first = db.hold()
    sheet.rerender({ written: text('uno') })
    sheet.unmount()
    await wait()

    const again = open({ note, written: text('uno'), recovered: true })
    db.hold()
    await type(again, 'uno dos')
    first()
    await wait()
    expect(draft()?.body).toBe('uno dos')
    expect(isOutdatedDraft(draft()!, (await listNotesNow())[0])).toBe(false)
  })

  /** Cierra la hoja con «uno» en camino y reabre la nota, que recupera ese texto. */
  async function reopenWhileSending() {
    const note = await seedNote('viejo')
    const sheet = open({ note })
    const first = db.hold()
    sheet.rerender({ written: text('uno') })
    sheet.unmount()
    await wait()
    return { first, again: open({ note, written: text('uno'), recovered: true }) }
  }

  it.each(['uno dos', 'viejo'])('al reabrir, el guardado anterior no pisa lo último escrito (%s)', async (last) => {
    const { first, again } = await reopenWhileSending()
    const second = db.hold()
    await type(again, last)
    // La respuesta del segundo llega antes que la del primero, si es que salió.
    second()
    await wait()
    first()
    await wait()
    expect(bodies()).toEqual([last])
    expect(draft()).toBeNull()
  })

  it('reabrir una nota nueva cuya creación sí llegó no la duplica', async () => {
    const sheet = open()
    db.hold()
    await type(sheet, 'idea')
    const left = loadNoteDraft('user-a', null, null)!
    db.seed('notes', { id: left.draftId, user_id: 'user-a', title: null, body: 'idea', items: null })

    db.hold()()
    const again = open({ written: text(left.body), recovered: true, draftId: left.draftId, ...(await reload()) })
    again.unmount()
    await wait()
    expect(bodies()).toEqual(['idea'])
    expect(loadNoteDraft('user-a', null, null)).toBeNull()
  })
})

describe('hoja que se abre sobre un alta todavía en camino', () => {
  /** «idea» sale, «idea larga» hace fila, y la lista ya enseña «idea». */
  async function creating() {
    const sheet = open()
    const release = db.hold()
    sheet.rerender({ written: text('idea') })
    await wait(AUTOSAVE_MS)
    sheet.rerender({ written: text('idea larga') })
    sheet.unmount()
    await wait()
    const id = loadNoteDraft('user-a', null, null)!.draftId!
    const listed: Note = {
      id, userId: 'user-a', title: null, body: 'idea', items: null, place: 'inbox', goalId: null, area: null,
      pinned: false, archivedAt: null, createdAt: '2025-12-01T00:00:00Z', updatedAt: '2025-12-01T00:00:00Z',
    }
    return { release, listed }
  }

  it.each([
    ['cerrarla', async (sheet: ReturnType<typeof open>) => sheet.unmount()],
    ['fijarla', async (sheet: ReturnType<typeof open>) => void sheet.result.current.ensureSaved()],
  ])('abrirla sin tocar nada y %s no pisa lo que hace fila', async (_name, act_) => {
    const { release, listed } = await creating()
    const opened = open({ note: listed })
    await act(async () => void (await act_(opened)))
    await wait()
    release()
    await wait()
    expect(bodies()).toEqual(['idea larga'])
  })
})

describe('nota nueva recuperada cuyo alta llegó con un texto anterior', () => {
  it('envía lo que ya había mandado para reescribir esa nota y no crear otra', async () => {
    const id = '11111111-1111-4111-8111-111111111111'
    db.seed('notes', {
      id, user_id: 'user-a', title: null, body: 'ab', items: null,
      created_at: '2025-12-01T00:00:00Z', updated_at: '2025-12-02T00:00:00Z',
    })
    saveNoteDraft({
      userId: 'user-a', noteId: null, goalId: null, title: '', body: 'abc', items: null, draftId: id,
      sent: [{ title: null, body: 'ab', items: null }],
    })
    open({ written: text('abc'), recovered: true, draftId: id }).unmount()
    await wait()
    expect(bodies()).toEqual(['abc'])
  })
})

describe('la misma nota en dos dispositivos', () => {
  const elsewhere = (over: Record<string, unknown>) =>
    Object.assign(db.rows('notes')[0], { updated_at: '2026-03-01T00:00:00Z', ...over })
  async function write(sheet: ReturnType<typeof open>, body: string) {
    sheet.rerender({ written: text(body) })
    await wait(AUTOSAVE_MS)
  }

  it('si la editaron en otro lado se conservan los dos textos y se avisa', async () => {
    const sheet = open({ note: await seedNote('viejo') })
    elsewhere({ body: 'del otro teléfono' })
    await write(sheet, 'el mío')
    expect(bodies()).toEqual(['del otro teléfono', 'el mío'])
    expect(toastText()).toContain('cambió en otro dispositivo')
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1', body: 'del otro teléfono' }))
    expect(sessionStorage.getItem(NOTE_DRAFT_KEY)).toBeNull()

    await write(sheet, 'el mío, sigo')
    expect(bodies()).toEqual(['del otro teléfono', 'el mío, sigo'])
  })

  it('la copia queda en el mismo lugar que la original', async () => {
    const note = await seedNote('viejo')
    Object.assign(db.rows('notes')[0], { place: 'area', area: 'salud' })
    const sheet = open({ note: { ...note, place: 'area', area: 'salud' } })
    elsewhere({ body: 'otro' })
    await write(sheet, 'el mío')
    expect(db.rows('notes')[1]).toMatchObject({ place: 'area', area: 'salud', body: 'el mío' })
  })

  it('fijarla o moverla en otro lado no crea una copia', async () => {
    const sheet = open({ note: await seedNote('viejo') })
    elsewhere({ pinned: true, place: 'ideas' })
    await write(sheet, 'el mío')
    expect(db.rows('notes')).toHaveLength(1)
    expect(db.rows('notes')[0]).toMatchObject({ body: 'el mío', pinned: true, place: 'ideas' })
  })

  it('un guardado propio cuya respuesta se perdió no cuenta como cambio ajeno', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('sin almacenamiento')
    })
    const sheet = open({ note: await seedNote('viejo') })
    db.fail(OFFLINE)
    await write(sheet, 'uno')
    db.fail(null)
    elsewhere({ body: 'uno' })
    await write(sheet, 'uno dos')
    vi.restoreAllMocks()
    expect(bodies()).toEqual(['uno dos'])
  })

  it('si la red cae al crear la copia, reintentar no deja dos', async () => {
    const sheet = open({ note: await seedNote('viejo') })
    elsewhere({ body: 'otro' })
    db.loseNextInsertResponse()
    await write(sheet, 'el mío')
    await write(sheet, 'el mío, sigo')
    expect(bodies()).toEqual(['otro', 'el mío, sigo'])
  })
})
