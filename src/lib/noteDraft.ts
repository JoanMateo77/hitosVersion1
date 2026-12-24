import type { NoteItem } from '@/lib/types'

/** Clave de los borradores de notas que no se pudieron guardar. */
export const NOTE_DRAFT_KEY = 'logralo.note-draft-v1'

/** Tope de borradores guardados a la vez; al pasarlo sale el más antiguo. */
export const MAX_NOTE_DRAFTS = 20

/** Lo escrito en una nota cuyo guardado falló (noteId null = nota nueva). */
export interface NoteDraft {
  noteId: string | null
  goalId: string | null
  title: string
  body: string
  items: NoteItem[] | null
}

export function serializeNoteDraft(draft: NoteDraft): string {
  return JSON.stringify(draft)
}

function isItem(value: unknown): value is NoteItem {
  if (value == null || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return typeof v.text === 'string' && typeof v.done === 'boolean'
}

const isNullableString = (v: unknown): v is string | null => v === null || typeof v === 'string'

/** Valida un borrador campo por campo; cualquier cosa rara → null. */
function readDraft(value: unknown): NoteDraft | null {
  if (value == null || typeof value !== 'object') return null
  const d = value as Record<string, unknown>
  if (!isNullableString(d.noteId) || !isNullableString(d.goalId)) return null
  if (typeof d.title !== 'string' || typeof d.body !== 'string') return null
  if (d.items !== null && !Array.isArray(d.items)) return null
  return {
    noteId: d.noteId,
    goalId: d.goalId,
    title: d.title,
    body: d.body,
    items: Array.isArray(d.items) ? d.items.filter(isItem) : null,
  }
}

function parseJson(raw: string | null): unknown {
  if (raw === null) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function parseNoteDraft(raw: string | null): NoteDraft | null {
  return readDraft(parseJson(raw))
}

/**
 * ¿El borrador es de la hoja que se está abriendo? Una nota existente, por su
 * id; una nueva, solo desde la misma pantalla (la misma meta, o la bandeja con
 * goalId null): así no aparece en otra meta ni se lleva una meta ajena.
 */
export function draftMatches(
  draft: NoteDraft,
  noteId: string | null,
  newGoalId: string | null,
): boolean {
  if (draft.noteId !== null) return draft.noteId === noteId
  return noteId === null && draft.goalId === newGoalId
}

/** Del más antiguo al más reciente. Un objeto suelto es el formato anterior (un solo borrador). */
function readAll(): NoteDraft[] {
  try {
    const parsed = parseJson(sessionStorage.getItem(NOTE_DRAFT_KEY))
    const list: unknown[] = Array.isArray(parsed) ? parsed : [parsed]
    return list.map(readDraft).filter((d) => d !== null)
  } catch {
    return []
  }
}

/** Devuelve false si el navegador no dejó escribir (modo privado estricto, sin espacio). */
function writeAll(drafts: NoteDraft[]): boolean {
  try {
    if (drafts.length === 0) sessionStorage.removeItem(NOTE_DRAFT_KEY)
    else sessionStorage.setItem(NOTE_DRAFT_KEY, JSON.stringify(drafts))
    return true
  } catch {
    return false
  }
}

/** Guarda o reemplaza el borrador de esa nota (o de ese destino, si es nueva). */
export function saveNoteDraft(draft: NoteDraft): boolean {
  const others = readAll().filter((d) => !draftMatches(d, draft.noteId, draft.goalId))
  return writeAll([...others, draft].slice(-MAX_NOTE_DRAFTS))
}

export function loadNoteDraft(noteId: string | null, newGoalId: string | null): NoteDraft | null {
  return readAll().find((d) => draftMatches(d, noteId, newGoalId)) ?? null
}

export function clearNoteDraft(noteId: string | null, newGoalId: string | null): void {
  writeAll(readAll().filter((d) => !draftMatches(d, noteId, newGoalId)))
}
