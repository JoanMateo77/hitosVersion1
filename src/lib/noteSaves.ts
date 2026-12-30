import type { Note } from '@/lib/types'
import type { NoteText } from '@/services/notes'

/** Guardados de una nota en esta pestaña; los comparten todas las hojas que la abran. */
export interface NoteLine {
  queue: Promise<unknown>
  /** Envíos sin respuesta, contando los que esperan turno. */
  pending: number
  /** La última versión que se sabe en la base; null = aún no se ha creado. */
  saved: Note | null
  /** Un envío falló y pudo haber llegado: hasta el próximo éxito, `saved` no es seguro. */
  doubtful?: boolean
  /** Lo enviado y sin confirmar, aunque el navegador no deje guardar borradores. */
  sent?: NoteText[]
  /** Id de la nota aparte que nace de un choque: reintentarla no crea dos. */
  copyId?: string
}

/** Tope de notas recordadas; las que tienen envíos pendientes no se sueltan. */
export const MAX_NOTE_LINES = 50

const lines = new Map<string, NoteLine>()
let owner: string | null = null
const openSheets = new Set<string>()

/** Marca el borrador de una hoja abierta; devuelve cómo soltarlo al cerrarla. */
export function holdDraft(draftId: string): () => void {
  openSheets.add(draftId)
  return () => void openSheets.delete(draftId)
}

export const isDraftOpen = (draftId: string): boolean => openSheets.has(draftId)

/** La cuenta puede cambiar sin recargar: nada de la anterior sigue aquí. */
export function claimNoteSaves(userId: string | null): void {
  if (userId === owner) return
  lines.clear()
  owner = userId
}

/** Otra clave para la misma nota: la nueva se conoce por su draftId hasta que la base le da id. */
export function linkNoteLine(id: string, line: NoteLine): void {
  lines.delete(id)
  lines.set(id, line)
  for (const [key, other] of lines) {
    if (lines.size <= MAX_NOTE_LINES) break
    if (other.pending === 0) lines.delete(key)
  }
}

/** `note` es la versión que la pantalla acaba de leer: manda si no hay nada en camino ni otra sabida. */
export function openNoteLine(id: string, note: Note | null): NoteLine {
  let line = lines.get(id)
  // Un alta repetida puede acabar en otra nota: la original no comparte fila con ella.
  if (!line || (note && line.saved && line.saved.id !== note.id)) line = { queue: Promise.resolve(), pending: 0, saved: note }
  if (line.pending === 0 || line.saved === null) line.saved = note
  linkNoteLine(id, line)
  return line
}

export function isSendingNote(id: string | undefined): boolean {
  return id !== undefined && (lines.get(id)?.pending ?? 0) > 0
}
