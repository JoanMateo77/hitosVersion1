// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  MAX_NOTE_DRAFTS,
  NOTE_DRAFT_KEY,
  adoptNoteDrafts,
  clearNoteDraft,
  draftMatches,
  loadNoteDraft,
  parseNoteDraft,
  saveNoteDraft,
  serializeNoteDraft,
  type NoteDraft,
} from './noteDraft'

const draft: NoteDraft = {
  userId: 'u1',
  noteId: 'n1',
  goalId: null,
  title: 'Viaje',
  body: '',
  items: [{ text: 'Pasaporte', done: true }],
}

describe('noteDraft', () => {
  it('ida y vuelta conserva el borrador', () => {
    expect(parseNoteDraft(serializeNoteDraft(draft))).toEqual(draft)
  })

  it('sin borrador o con JSON roto devuelve null', () => {
    expect(parseNoteDraft(null)).toBeNull()
    expect(parseNoteDraft('{roto')).toBeNull()
    expect(parseNoteDraft('42')).toBeNull()
  })

  it('descarta campos con tipos inválidos', () => {
    expect(parseNoteDraft(JSON.stringify({ ...draft, body: 3 }))).toBeNull()
    expect(
      parseNoteDraft(JSON.stringify({ ...draft, items: [{ text: 'a' }, { text: 'b', done: false }] })),
    ).toEqual({ ...draft, items: [{ text: 'b', done: false }] })
  })

  it('acepta nota nueva (sin id) y texto (items null)', () => {
    const fresh: NoteDraft = { userId: 'u1', noteId: null, goalId: 'g1', title: '', body: 'hola', items: null }
    expect(parseNoteDraft(serializeNoteDraft(fresh))).toEqual(fresh)
  })
})

describe('draftMatches', () => {
  it('una nota existente se recupera solo al abrir esa misma nota', () => {
    expect(draftMatches(draft, 'n1', null)).toBe(true)
    expect(draftMatches(draft, 'n1', 'g9')).toBe(true)
    expect(draftMatches(draft, 'n2', null)).toBe(false)
    expect(draftMatches(draft, null, null)).toBe(false)
  })

  it('una nota nueva se recupera solo desde la misma pantalla (misma meta o la bandeja)', () => {
    const fromGoal: NoteDraft = { ...draft, noteId: null, goalId: 'g1' }
    expect(draftMatches(fromGoal, null, 'g1')).toBe(true)
    expect(draftMatches(fromGoal, null, null)).toBe(false)
    expect(draftMatches(fromGoal, null, 'g2')).toBe(false)
    const fromInbox: NoteDraft = { ...draft, noteId: null, goalId: null }
    expect(draftMatches(fromInbox, null, null)).toBe(true)
    expect(draftMatches(fromInbox, null, 'g1')).toBe(false)
    expect(draftMatches(fromInbox, 'n1', null)).toBe(false)
  })
})

const written = (noteId: string | null, body: string, goalId: string | null = null, userId = 'u1'): NoteDraft => ({
  userId,
  noteId,
  goalId,
  title: '',
  body,
  items: null,
})

describe('borradores guardados', () => {
  beforeEach(() => sessionStorage.clear())

  it('uno por nota y uno por destino de nota nueva; descartar uno deja los demás', () => {
    saveNoteDraft(written('n1', 'primera'))
    saveNoteDraft(written('n2', 'segunda'))
    saveNoteDraft(written(null, 'bandeja'))
    saveNoteDraft(written(null, 'de la meta', 'g1'))
    saveNoteDraft(written('n1', 'primera, corregida'))

    expect(loadNoteDraft('u1', 'n1', null)?.body).toBe('primera, corregida')
    clearNoteDraft('u1', 'n1', null)
    expect(loadNoteDraft('u1', 'n1', null)).toBeNull()
    expect(loadNoteDraft('u1', 'n2', null)?.body).toBe('segunda')
    expect(loadNoteDraft('u1', null, null)?.body).toBe('bandeja')
    expect(loadNoteDraft('u1', null, 'g1')?.body).toBe('de la meta')
  })

  it('dos notas nuevas del mismo destino no se pisan: se recupera la última y cada una se borra sola', () => {
    saveNoteDraft({ ...written(null, 'primera'), draftId: 'a' })
    saveNoteDraft({ ...written(null, 'segunda'), draftId: 'b' })
    saveNoteDraft({ ...written(null, 'segunda, corregida'), draftId: 'b' })

    expect(loadNoteDraft('u1', null, null)?.body).toBe('segunda, corregida')
    clearNoteDraft('u1', null, null, 'b')
    expect(loadNoteDraft('u1', null, null)?.body).toBe('primera')
    clearNoteDraft('u1', null, null, 'a')
    expect(loadNoteDraft('u1', null, null)).toBeNull()
  })

  it('lee el borrador del formato anterior y lo conserva al guardar otro', () => {
    const legacy: Partial<NoteDraft> = written('n1', 'de antes')
    delete legacy.userId
    sessionStorage.setItem(NOTE_DRAFT_KEY, JSON.stringify(legacy))
    adoptNoteDrafts('u1')
    expect(loadNoteDraft('u1', 'n1', null)?.body).toBe('de antes')
    saveNoteDraft(written('n2', 'nuevo'))
    expect(loadNoteDraft('u1', 'n1', null)?.body).toBe('de antes')
  })

  it('al pasar el tope sale el más antiguo, nunca el recién escrito', () => {
    for (let i = 0; i <= MAX_NOTE_DRAFTS; i++) saveNoteDraft(written(`n${i}`, `texto ${i}`))
    expect(loadNoteDraft('u1', 'n0', null)).toBeNull()
    expect(loadNoteDraft('u1', 'n1', null)?.body).toBe('texto 1')
    expect(loadNoteDraft('u1', `n${MAX_NOTE_DRAFTS}`, null)?.body).toBe(`texto ${MAX_NOTE_DRAFTS}`)
  })

  it('el tope es por cuenta: llenar el de una no borra lo de otra', () => {
    saveNoteDraft(written('n0', 'de la otra', null, 'u2'))
    for (let i = 0; i <= MAX_NOTE_DRAFTS; i++) saveNoteDraft(written(`n${i}`, `texto ${i}`))
    expect(loadNoteDraft('u2', 'n0', null)?.body).toBe('de la otra')
  })
})
