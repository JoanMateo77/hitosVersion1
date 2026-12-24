import { useEffect, useRef, useState } from 'react'
import { useSession } from '@/app/session'
import { useToast } from '@/app/toast'
import type { Note, NoteItem } from '@/lib/types'
import { createNote, deleteNote, updateNote } from '@/services/notes'
import { isBlankNote } from '@/domain/notes'
import { clearNoteDraft, sameDraftSlot, saveNoteDraft, type NoteDraft } from '@/lib/noteDraft'

/** Lo escrito en la hoja, tal cual (sin limpiar: es lo que se rescata si falla). */
export interface Written {
  title: string
  body: string
  items: NoteItem[] | null
}

/** idle: nada que contar · saving: escribiendo en la base · saved · error: quedó sin guardar. */
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

/** Espera tras la última tecla antes de guardar solo. */
export const AUTOSAVE_MS = 800

let draftSeq = 0
const newDraftId = () => `${Date.now()}-${++draftSeq}`

/** Contenido listo para guardar: título vacío → null, lista sin renglones vacíos. */
function cleanContent(text: Written) {
  return {
    title: text.title.trim() === '' ? null : text.title.trim(),
    body: text.items ? '' : text.body,
    items: text.items ? text.items.filter((i) => i.text.trim() !== '') : null,
  }
}

/** Por valor: la base (jsonb) no conserva el orden de las claves de cada elemento. */
function itemsKey(items: NoteItem[] | null): string {
  return JSON.stringify(items?.map((i) => [i.text, i.done, i.indented === true]) ?? null)
}

function sameContent(note: Note, content: ReturnType<typeof cleanContent>): boolean {
  return note.title === content.title && note.body === content.body && itemsKey(note.items) === itemsKey(content.items)
}

/** ¿La nota cambió desde que se escribió el borrador? Retomarlo solo pisaría ese cambio. */
export function isOutdatedDraft(draft: NoteDraft, note: Note): boolean {
  return draft.baseUpdatedAt !== note.updatedAt && !sameContent(note, cleanContent(draft))
}

/**
 * Guardado de la hoja de una nota, por un solo camino:
 * - automático, AUTOSAVE_MS después de dejar de escribir;
 * - al pasar la app a segundo plano (el sistema puede cerrarla);
 * - al salir de la hoja por cualquier vía (cierre animado, atrás, cambio de ruta).
 *
 * Los guardados van en fila: dos seguidos nunca crean la nota dos veces. Si uno
 * falla, lo escrito queda en sessionStorage para retomarlo al reabrir. Una nota
 * creada aquí que termina vacía se elimina al salir (como si no hubiera existido).
 */
export function useNoteSave({
  note,
  newGoalId,
  recovered,
  draftId: recoveredId,
  locked = false,
  written,
  onChange,
  onRemove,
}: {
  note: Note | null
  newGoalId: string | null
  /** Hubo un borrador rescatado: se limpia en cuanto algo se guarde. */
  recovered: boolean
  /** El id del borrador rescatado, para reemplazar ese y no otro. */
  draftId?: string
  /** Hay un borrador esperando que la persona elija: nada lo guarda ni lo reemplaza. */
  locked?: boolean
  written: Written
  onChange: (note: Note) => void
  onRemove: (id: string) => void
}) {
  const { userId } = useSession()
  const { toast } = useToast()
  const [saved, setSaved] = useState<Note | null>(note)
  const [status, setStatus] = useState<SaveStatus>('idle')
  const savedRef = useRef<Note | null>(note)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  /** true: ya se guardó al salir, o una acción dejó todo listo (no volver a guardar). */
  const doneRef = useRef(false)
  // Dónde está el borrador de esta hoja: el primer guardado que funcione lo borra,
  // para que no reaparezca ni pise lo que ya quedó en la base.
  const [draftId] = useState(() => (recovered ? recoveredId : newDraftId()))
  const slot = { noteId: note?.id ?? null, goalId: newGoalId, draftId }
  const draftPending = useRef<Pick<NoteDraft, 'noteId' | 'goalId' | 'draftId'> | null>(recovered ? slot : null)
  /** La persona eligió recuperar el borrador: se limpia como cualquier otro rescate. */
  function adoptDraft() {
    draftPending.current = slot
  }
  function clearDraft() {
    const pending = draftPending.current
    if (!pending) return
    draftPending.current = null
    clearNoteDraft(userId, pending.noteId, pending.goalId, pending.draftId)
  }
  const createdHere = note === null

  function remember(next: Note) {
    savedRef.current = next
    setSaved(next)
    onChange(next)
  }

  /**
   * Guarda (crea o actualiza) y devuelve la nota; null si es nueva y está vacía.
   * `keepBlank`: una nota creada aquí no se vacía en la base mientras se edita
   * (se borra al salir si queda así).
   */
  function ensureSaved(text: Written = written, keepBlank = false): Promise<Note | null> {
    const content = cleanContent(text)
    const run = queue.current.then(async () => {
      const current = savedRef.current
      const blank = isBlankNote(content)
      if (current === null && blank) {
        // Borrar todo el texto rescatado también es descartarlo.
        clearDraft()
        return null
      }
      if (current !== null && sameContent(current, content)) {
        clearDraft()
        return current
      }
      if (current !== null && keepBlank && blank && createdHere) return current
      setStatus('saving')
      const result = current === null
        ? await createNote(userId, { ...content, goalId: newGoalId })
        : await updateNote(current.id, content)
      remember(result)
      setStatus('saved')
      clearDraft()
      return result
    })
    queue.current = run.catch(() => undefined)
    return run
  }

  function draftOf(text: Written): NoteDraft {
    const base = savedRef.current
    return { userId, noteId: base?.id ?? null, goalId: newGoalId, draftId, baseUpdatedAt: base?.updatedAt, ...text }
  }

  /** Devuelve false si el navegador no dejó guardar el borrador. */
  function rescue(text: Written): boolean {
    const draft = draftOf(text)
    if (!saveNoteDraft(draft)) return false
    const pending = draftPending.current
    // Una nota nueva que ya se creó deja atrás el borrador de "nota nueva".
    if (pending && !sameDraftSlot(draft, pending)) clearDraft()
    draftPending.current = { noteId: draft.noteId, goalId: draft.goalId, draftId }
    return true
  }

  /** Guardado que no espera nadie: si falla, rescata lo escrito. */
  function persist(text: Written, keepBlank: boolean, onFail?: (rescued: boolean) => void) {
    if (locked) return
    ensureSaved(text, keepBlank).catch(() => {
      setStatus('error')
      const rescued = rescue(text)
      onFail?.(rescued)
    })
  }

  // --- Automático -------------------------------------------------------------
  const writtenKey = JSON.stringify(written)
  const writtenRef = useRef(written)
  const firstKey = useRef(writtenKey)
  const persistRef = useRef(persist)
  // Los temporizadores y el desmontaje leen lo último escrito, no lo del primer render.
  useEffect(() => {
    writtenRef.current = written
    persistRef.current = persist
  })
  useEffect(() => {
    // Abrir la hoja no es escribir: sin cambios no hay nada que guardar.
    if (writtenKey === firstKey.current) return
    const t = window.setTimeout(() => {
      if (!doneRef.current) persistRef.current(writtenRef.current, true)
    }, AUTOSAVE_MS)
    return () => window.clearTimeout(t)
  }, [writtenKey])

  // --- Segundo plano -------------------------------------------------------------
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && !doneRef.current) {
        persistRef.current(writtenRef.current, true)
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  // --- Al salir --------------------------------------------------------------
  /** Idempotente: nota nueva vacía → nada; sin cambios → nada. */
  function leave() {
    if (doneRef.current) return
    doneRef.current = true
    const text = writtenRef.current
    const blank = isBlankNote(cleanContent(text))
    if (createdHere && blank) {
      // Se guardó sola mientras tenía texto y después se vació: se elimina.
      void queue.current.then(async () => {
        const current = savedRef.current
        if (current === null) return
        await deleteNote(current.id)
        onRemove(current.id)
      }).catch(() => undefined)
      clearDraft()
      return
    }
    persist(text, false, (rescued) =>
      toast(
        rescued
          ? 'No pudimos guardar la nota. La recuperamos al abrirla de nuevo.'
          : 'No pudimos guardar la nota y este navegador no permite conservar una copia.',
        'warning',
      ),
    )
  }

  const leaveRef = useRef(leave)
  useEffect(() => {
    leaveRef.current = leave
  })
  // Desmontaje sin animación de cierre (atrás de Android/PWA, cambio de ruta).
  // Se guarda en el tick siguiente: si es el desmontaje de prueba de StrictMode,
  // el montaje que sigue lo cancela (si no, una nota rescatada se crearía al abrir).
  const pendingLeave = useRef<number | null>(null)
  useEffect(() => {
    if (pendingLeave.current !== null) {
      window.clearTimeout(pendingLeave.current)
      pendingLeave.current = null
    }
    return () => {
      pendingLeave.current = window.setTimeout(() => leaveRef.current(), 0)
    }
  }, [])

  /**
   * Una acción va a dejar todo guardado (o eliminado): ni el guardado
   * automático ni la salida vuelven a guardar. `false` lo deshace si la acción falla.
   */
  function skipLeave(skip = true) {
    doneRef.current = skip
  }

  return { saved, status, ensureSaved, remember, leave, skipLeave, clearDraft, adoptDraft }
}
