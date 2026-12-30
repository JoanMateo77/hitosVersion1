import type { Note, NoteItem } from '@/lib/types'

/** Clave de los borradores de notas que no se pudieron guardar. */
export const NOTE_DRAFT_KEY = 'logralo.note-draft-v1'

/** Tope de borradores por cuenta; al pasarlo sale el más antiguo. */
export const MAX_NOTE_DRAFTS = 20

let draftSeq = 0
/** Un uuid sirve además de id de la nota nueva; sin contexto seguro no hay randomUUID. */
export const newDraftId = () => crypto.randomUUID?.() ?? `${Date.now()}-${++draftSeq}`

type SentText = Pick<Note, 'title' | 'body' | 'items'>

/** Tope de envíos sin confirmar que recuerda un borrador. */
export const MAX_SENT = 10

/** Lo escrito en una nota y aún sin confirmar (noteId null = nota nueva). */
export interface NoteDraft {
  /** Cuenta que lo escribió; null = formato anterior, aún sin asignar. */
  userId: string | null
  noteId: string | null
  goalId: string | null
  title: string
  body: string
  items: NoteItem[] | null
  /** Distingue dos notas nuevas del mismo destino; los borradores anteriores no lo traen. */
  draftId?: string
  /** updatedAt de la nota sobre la que se escribió; sin él no se sabe si cambió después. */
  baseUpdatedAt?: string
  /** Lo enviado y sin confirmar: si la nota dice alguno de estos, el cambio es propio. */
  sent?: SentText[]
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

function readSent(value: unknown): SentText | null {
  if (value == null || typeof value !== 'object') return null
  const s = value as Record<string, unknown>
  if (!isNullableString(s.title) || typeof s.body !== 'string') return null
  if (s.items !== null && !Array.isArray(s.items)) return null
  return { title: s.title, body: s.body, items: Array.isArray(s.items) ? s.items.filter(isItem) : null }
}

/** Valida un borrador campo por campo; cualquier cosa rara → null. */
function readDraft(value: unknown): NoteDraft | null {
  if (value == null || typeof value !== 'object') return null
  const d = value as Record<string, unknown>
  if (!isNullableString(d.noteId) || !isNullableString(d.goalId)) return null
  if (typeof d.title !== 'string' || typeof d.body !== 'string') return null
  if (d.items !== null && !Array.isArray(d.items)) return null
  return {
    userId: typeof d.userId === 'string' ? d.userId : null,
    noteId: d.noteId,
    goalId: d.goalId,
    title: d.title,
    body: d.body,
    items: Array.isArray(d.items) ? d.items.filter(isItem) : null,
    draftId: typeof d.draftId === 'string' ? d.draftId : undefined,
    baseUpdatedAt: typeof d.baseUpdatedAt === 'string' ? d.baseUpdatedAt : undefined,
    sent: Array.isArray(d.sent) ? d.sent.map(readSent).filter((s) => s !== null) : undefined,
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

const isDraftOf = (
  d: NoteDraft,
  userId: string | null,
  noteId: string | null,
  newGoalId: string | null,
) => d.userId === userId && draftMatches(d, noteId, newGoalId)

type DraftSlot = Pick<NoteDraft, 'noteId' | 'goalId' | 'draftId'>

/** ¿Ocupan el mismo lugar? Una nota existente, por su id; una nueva, además por el del borrador. */
export function sameDraftSlot(a: DraftSlot, b: DraftSlot): boolean {
  if (a.noteId !== null || b.noteId !== null) return a.noteId === b.noteId
  return a.goalId === b.goalId && a.draftId === b.draftId
}

/** Guarda o reemplaza el borrador de esa nota (o el suyo, si es nueva). */
export function saveNoteDraft(draft: NoteDraft): boolean {
  const all = readAll().filter((d) => d.userId !== draft.userId || !sameDraftSlot(d, draft))
  all.push(draft)
  const mine = all.filter((d) => d.userId === draft.userId)
  const dropped = new Set(mine.slice(0, -MAX_NOTE_DRAFTS))
  return writeAll(all.filter((d) => !dropped.has(d)))
}

export function loadNoteDraft(
  userId: string,
  noteId: string | null,
  newGoalId: string | null,
  skip: (draft: NoteDraft) => boolean = () => false,
): NoteDraft | null {
  // De una nota nueva puede haber varios: primero el más reciente.
  return readAll().filter((d) => isDraftOf(d, userId, noteId, newGoalId) && !skip(d)).at(-1) ?? null
}

/** Los de esa cuenta, del más reciente al más antiguo. */
export function listNoteDrafts(userId: string): NoteDraft[] {
  return readAll().filter((d) => d.userId === userId).reverse()
}

/** El texto de una nota que ya no existe pasa a ser el de una nota nueva de `goalId`. */
export function reassignNoteDraft(userId: string, noteId: string, goalId: string | null): boolean {
  const draft = findNoteDraft(userId, { noteId, goalId: null })
  if (!draft) return false
  const moved = { ...draft, noteId: null, goalId, draftId: newDraftId(), baseUpdatedAt: undefined, sent: undefined }
  if (!saveNoteDraft(moved)) return false
  clearNoteDraft(userId, noteId, null)
  return true
}

export function findNoteDraft(userId: string, slot: DraftSlot): NoteDraft | null {
  return readAll().find((d) => d.userId === userId && sameDraftSlot(d, slot)) ?? null
}

export function clearNoteDraft(userId: string, noteId: string | null, newGoalId: string | null, draftId?: string): void {
  const slot = { noteId, goalId: newGoalId, draftId }
  writeAll(readAll().filter((d) => d.userId !== userId || !sameDraftSlot(d, slot)))
}

/** Los borradores del formato anterior pasan a la primera cuenta con sesión que los vea. */
export function adoptNoteDrafts(userId: string): void {
  const all = readAll()
  if (all.some((d) => d.userId === null)) writeAll(all.map((d) => ({ ...d, userId: d.userId ?? userId })))
}

/** Borra los de esa cuenta y los que no tienen dueño; con null, todos. */
export function removeNoteDrafts(userId: string | null): void {
  writeAll(userId === null ? [] : readAll().filter((d) => d.userId !== null && d.userId !== userId))
}
