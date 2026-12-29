import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OFFLINE } from '@/test/fakeDb'
import { createNote, deleteNote, listNotes, NoteGoneError, noteExists, restoreNote, saveNoteText, setNotePinned } from './notes'

const db = await vi.hoisted(async () => (await import('@/test/fakeDb')).createFakeDb())
vi.mock('@/lib/supabase', () => ({ supabase: db.client }))

beforeEach(() => db.reset())

describe('notas en la base', () => {
  it('un fallo al listar se lanza: nunca se muestra como "no tienes notas"', async () => {
    db.fail(OFFLINE)
    await expect(listNotes('u')).rejects.toThrow('Failed to fetch')
  })

  it('cada persona lista solo sus notas', async () => {
    await createNote('u', { body: 'mía' })
    await createNote('otra', { body: 'ajena' })
    expect((await listNotes('u')).map((n) => n.body)).toEqual(['mía'])
  })

  it('deshacer un borrado devuelve la misma nota, con su id, fechas y lista', async () => {
    const created = await createNote('u', { body: '', items: [{ text: 'leche', done: true }], goalId: 'g1' })
    const note = await setNotePinned(created.id, true)
    await deleteNote(note.id)
    expect(await listNotes('u')).toEqual([])
    await restoreNote(note)
    expect(await listNotes('u')).toEqual([note])
  })

  it('fijar no cambia la fecha de edición; escribir sí', async () => {
    const note = await createNote('u', { body: 'a' })
    expect((await setNotePinned(note.id, true)).updatedAt).toBe(note.updatedAt)
    expect((await saveNoteText(note, { ...note, body: 'b' })).updatedAt).not.toBe(note.updatedAt)
  })

  it('un borrado rechazado se lanza', async () => {
    db.fail({ message: 'permission denied' })
    await expect(deleteNote('n1')).rejects.toThrow('permission denied')
  })
})

describe('repetir un alta que ya había llegado', () => {
  const id = 'n-repetida'
  const create = (body: string) => createNote('u', { id, body })
  const bodies = () => db.rows('notes').map((n) => n.body)
  const editElsewhere = () => Object.assign(db.rows('notes')[0], { body: 'del otro dispositivo', updated_at: '2027-01-01T00:00:00Z' })

  beforeEach(async () => void (await create('primera versión')))

  it('si nadie la tocó, la actualiza', async () => {
    expect((await create('con más texto')).id).toBe(id)
    expect(bodies()).toEqual(['con más texto'])
  })

  it('si dice lo mismo, no la vuelve a escribir', async () => {
    const before = db.rows('notes')[0].updated_at
    await create('primera versión')
    expect(db.rows('notes')[0].updated_at).toBe(before)
  })

  it.each([
    ['antes de repetir', () => void editElsewhere()],
    ['entre la lectura y la escritura', () => db.beforeNextUpdate(editElsewhere)],
  ])('si la editaron %s, deja esa edición y crea otra', async (_name, edit) => {
    edit()
    expect((await create('con más texto')).id).not.toBe(id)
    expect(bodies()).toEqual(['del otro dispositivo', 'con más texto'])
  })
})

describe('dar una nota por eliminada', () => {
  const update = () => setNotePinned('no-esta', true)

  it('con la misma sesión antes y después, sí', async () => {
    await expect(update()).rejects.toBeInstanceOf(NoteGoneError)
    expect(await noteExists('user-a', 'no-esta')).toBe(false)
  })

  it.each([
    ['sin sesión', () => db.signedInAs(null)],
    ['con la sesión de otra cuenta', () => db.signedInAs('user-b')],
  ])('%s no se concluye nada al preguntar', async (_name, breakSession) => {
    breakSession()
    await expect(noteExists('user-a', 'no-esta')).rejects.toThrow()
  })

  it('una escritura sin sesión es un error corriente', async () => {
    db.signedInAs(null)
    await expect(update()).rejects.not.toBeInstanceOf(NoteGoneError)
  })

  it('tampoco si la sesión cambia mientras se escribe', async () => {
    db.beforeNextUpdate(() => db.signedInAs(null))
    await expect(update()).rejects.not.toBeInstanceOf(NoteGoneError)
  })
})

describe('repetir un alta sobre una repetición que también perdió la respuesta', () => {
  const id = 'n-dos-veces'
  const create = (body: string, ...sent: string[]) =>
    createNote('u', { id, body, sent: sent.map((s) => ({ title: null, body: s, items: null })) })
  const bodies = () => db.rows('notes').map((n) => n.body)

  beforeEach(async () => {
    await create('a')
    await create('ab', 'a')
  })

  it('si la nota dice algo que envió esta pestaña, la reescribe en vez de duplicarla', async () => {
    expect((await create('abc', 'a', 'ab')).id).toBe(id)
    expect(bodies()).toEqual(['abc'])
  })

  it('aun así no pisa una edición que llega entre la lectura y la escritura', async () => {
    db.beforeNextUpdate(() => Object.assign(db.rows('notes')[0], { body: 'ajena', updated_at: '2027-01-01T00:00:00Z' }))
    await create('abc', 'a', 'ab')
    expect(bodies()).toEqual(['ajena', 'abc'])
  })
})
