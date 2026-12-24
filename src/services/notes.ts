import type { NicheId, Note, NoteItem, NotePlace } from '@/lib/types'
import { supabase } from '@/lib/supabase'
import { sameNoteText } from '@/domain/notes'
import { UserMessageError } from '@/lib/errors'

interface NoteRow {
  id: string
  user_id: string
  title: string | null
  body: string
  items: NoteItem[] | null
  place: string
  goal_id: string | null
  area: string | null
  pinned: boolean
  archived_at: string | null
  created_at: string
  updated_at: string
}

function mapNote(row: NoteRow): Note {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    body: row.body,
    items: row.items ?? null,
    place: row.place as NotePlace,
    goalId: row.goal_id,
    area: (row.area as NicheId | null) ?? null,
    pinned: row.pinned,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** La nota que se quería cambiar ya no está. */
export class NoteGoneError extends UserMessageError {
  constructor() {
    super('Esta nota se eliminó en otro dispositivo.')
  }
}

/** `single()` sin ninguna fila. */
const NO_ROWS = 'PGRST116'

/** ¿El error de PostgREST es "esa tabla no existe"? (migración 0017 sin aplicar) */
function isMissingTable(error: { code?: string } | null): boolean {
  return error?.code === '42P01' || error?.code === 'PGRST205'
}

function failure(error: { code?: string; message: string }): Error {
  return new Error(
    isMissingTable(error) ? 'Falta aplicar la migración 0017 para usar Notas.' : error.message,
  )
}

export async function listNotes(userId: string): Promise<Note[]> {
  const { data, error } = await supabase
    .from('notes')
    .select('*')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
  // Sin la tabla (migración 0017 sin aplicar) se avisa con su mensaje: una
  // lista vacía haría creer que no hay notas.
  if (error) throw failure(error)
  return (data as NoteRow[]).map(mapNote)
}

/** Lanza si no se pudo preguntar: eso no significa que la nota no exista. */
export async function noteExists(userId: string, id: string): Promise<boolean> {
  const before = await sessionUserId()
  const { data, error } = await supabase.from('notes').select('id').eq('id', id).maybeSingle()
  if (error) throw failure(error)
  if (data !== null) return true
  if (before !== userId || (await sessionUserId()) !== userId) throw new Error('Sin sesión con la que comprobarlo')
  return false
}

export interface NewNoteInput {
  /** Fijarlo hace repetible el alta: si ya se había creado, se actualiza. */
  id?: string
  title?: string | null
  body: string
  items?: NoteItem[] | null
  goalId?: string | null
  /** Lo que ya se envió para esta alta sin saber si llegó. */
  sent?: Pick<Note, 'title' | 'body' | 'items'>[]
}

export async function createNote(userId: string, input: NewNoteInput): Promise<Note> {
  const goalId = input.goalId ?? null
  const { data, error } = await supabase
    .from('notes')
    .insert({
      ...(input.id ? { id: input.id } : {}),
      user_id: userId,
      title: input.title ?? null,
      body: input.body,
      items: input.items ?? null,
      place: goalId ? 'goal' : 'inbox',
      goal_id: goalId,
    })
    .select('*')
    .single()
  if (error?.code === DUPLICATE_KEY && input.id) return repeatCreate(userId, input.id, input)
  if (error) throw failure(error)
  return mapNote(data as NoteRow)
}

const DUPLICATE_KEY = '23505'

/**
 * Esa alta ya había llegado. Solo se reescribe si nadie editó la nota desde que
 * se creó (created_at y updated_at nacen iguales) o si dice algo enviado desde
 * aquí; si no, va a otra nota.
 */
async function repeatCreate(userId: string, id: string, input: NewNoteInput): Promise<Note> {
  const content = { title: input.title ?? null, body: input.body, items: input.items ?? null }
  const { data, error } = await supabase.from('notes').select('*').eq('id', id).maybeSingle()
  if (error) throw failure(error)
  const row = data as NoteRow | null
  if (row && sameNoteText(mapNote(row), content)) return mapNote(row)
  const ours = row && (row.updated_at === row.created_at || input.sent?.some((s) => sameNoteText(mapNote(row), s)))
  if (ours) {
    const updated = await supabase
      .from('notes')
      .update({ ...content, updated_at: new Date().toISOString() })
      .eq('id', id)
      // La condición va también aquí: entre la lectura y la escritura puede llegar otra edición.
      .eq('updated_at', row.updated_at)
      .select('*')
      .maybeSingle()
    if (updated.error) throw failure(updated.error)
    if (updated.data) return mapNote(updated.data as NoteRow)
  }
  return createNote(userId, { ...input, id: undefined })
}

async function sessionUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession()
  return data.session?.user.id ?? null
}

async function patchNote(id: string, patch: Record<string, unknown>): Promise<Note> {
  // Sin sesión RLS no devuelve filas: "no hay ninguna" solo vale con la misma antes y después.
  const user = await sessionUserId()
  const { data, error } = await supabase
    .from('notes')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single()
  if (error?.code === NO_ROWS && user !== null && (await sessionUserId()) === user) throw new NoteGoneError()
  if (error) throw failure(error)
  return mapNote(data as NoteRow)
}

export function updateNote(
  id: string,
  patch: Partial<Pick<Note, 'title' | 'body' | 'items' | 'pinned'>>,
): Promise<Note> {
  const row: Record<string, unknown> = {}
  if (patch.title !== undefined) row.title = patch.title
  if (patch.body !== undefined) row.body = patch.body
  if (patch.items !== undefined) row.items = patch.items
  if (patch.pinned !== undefined) row.pinned = patch.pinned
  // Solo escribir cambia la fecha: fijar, mover o archivar no es editar.
  if (patch.title !== undefined || patch.body !== undefined || patch.items !== undefined)
    row.updated_at = new Date().toISOString()
  return patchNote(id, row)
}

export type NoteDestination =
  | { place: 'inbox' | 'ideas' }
  | { place: 'goal'; goalId: string }
  | { place: 'area'; area: NicheId }

/** Mueve la nota a otro lugar; limpia los vínculos que ya no aplican. */
export function fileNote(id: string, to: NoteDestination): Promise<Note> {
  return patchNote(id, {
    place: to.place,
    goal_id: to.place === 'goal' ? to.goalId : null,
    area: to.place === 'area' ? to.area : null,
  })
}

export function setNoteArchived(id: string, archived: boolean): Promise<Note> {
  return patchNote(id, { archived_at: archived ? new Date().toISOString() : null })
}

export async function deleteNote(id: string): Promise<void> {
  const { error } = await supabase.from('notes').delete().eq('id', id)
  if (error) throw failure(error)
}

/** Deshacer un borrado: vuelve a insertar la misma nota (mismo id y fechas). */
export async function restoreNote(note: Note): Promise<Note> {
  const { data, error } = await supabase
    .from('notes')
    .insert({
      id: note.id,
      user_id: note.userId,
      title: note.title,
      body: note.body,
      items: note.items,
      place: note.place,
      goal_id: note.goalId,
      area: note.area,
      pinned: note.pinned,
      archived_at: note.archivedAt,
      created_at: note.createdAt,
      updated_at: note.updatedAt,
    })
    .select('*')
    .single()
  if (error) throw failure(error)
  return mapNote(data as NoteRow)
}
