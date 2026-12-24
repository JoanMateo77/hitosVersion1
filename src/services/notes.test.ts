import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OFFLINE } from '@/test/fakeDb'
import { createNote, deleteNote, listNotes, restoreNote, updateNote } from './notes'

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
    const note = await updateNote(created.id, { pinned: true })
    await deleteNote(note.id)
    expect(await listNotes('u')).toEqual([])
    await restoreNote(note)
    expect(await listNotes('u')).toEqual([note])
  })

  it('fijar no cambia la fecha de edición; escribir sí', async () => {
    const note = await createNote('u', { body: 'a' })
    expect((await updateNote(note.id, { pinned: true })).updatedAt).toBe(note.updatedAt)
    expect((await updateNote(note.id, { body: 'b' })).updatedAt).not.toBe(note.updatedAt)
  })

  it('un borrado rechazado se lanza', async () => {
    db.fail({ message: 'permission denied' })
    await expect(deleteNote('n1')).rejects.toThrow('permission denied')
  })
})
