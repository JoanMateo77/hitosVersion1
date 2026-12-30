import { useEffect, useRef, useState } from 'react'
import { useSession } from '@/app/session'
import { useToast } from '@/app/toast'
import type { Note, NoteItem } from '@/lib/types'
import { createNote, deleteNote, NoteChangedError, NoteGoneError, saveNoteText, type NoteText } from '@/services/notes'
import { isBlankNote, sameNoteText } from '@/domain/notes'
import { clearNoteDraft, findNoteDraft, listNoteDrafts, MAX_SENT, newDraftId, saveNoteDraft, type NoteDraft } from '@/lib/noteDraft'
import { isUuid } from '@/lib/uuid'
import { holdDraft, isDraftOpen, isSendingNote, linkNoteLine, openNoteLine } from '@/lib/noteSaves'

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

/** Contenido listo para guardar: título vacío → null, lista sin renglones vacíos. */
function cleanContent(text: Written) {
  return {
    title: text.title.trim() === '' ? null : text.title.trim(),
    body: text.items ? '' : text.body,
    items: text.items ? text.items.filter((i) => i.text.trim() !== '') : null,
  }
}

/** ¿La nota cambió desde que se escribió el borrador? Retomarlo solo pisaría ese cambio. */
export function isOutdatedDraft(draft: NoteDraft, note: Note): boolean {
  if (draft.baseUpdatedAt === note.updatedAt || sameNoteText(note, cleanContent(draft))) return false
  return !draft.sent?.some((sent) => sameNoteText(note, sent))
}

/**
 * El alta llegó pero la pestaña no se enteró: la nota lleva el id del borrador de
 * "nota nueva", que sobra o pasa a ser el de esa nota.
 */
export function reconcileNewDrafts(userId: string, notes: Note[]): void {
  for (const draft of listNoteDrafts(userId)) {
    const note = draft.noteId === null ? notes.find((n) => n.id === draft.draftId) : undefined
    if (!note || isSendingNote(note.id) || isDraftOpen(note.id)) continue
    if (!sameNoteText(note, cleanContent(draft))) {
      if (findNoteDraft(userId, { noteId: note.id, goalId: null })) continue
      // Con la nota intacta se retoma solo; si la editaron, la persona elige.
      const baseUpdatedAt = note.updatedAt === note.createdAt ? note.updatedAt : undefined
      if (!saveNoteDraft({ ...draft, noteId: note.id, goalId: note.goalId, baseUpdatedAt })) continue
    }
    clearNoteDraft(userId, null, draft.goalId, draft.draftId)
  }
}

/**
 * Guardado de la hoja de una nota, por un solo camino:
 * - automático, AUTOSAVE_MS después de dejar de escribir;
 * - al pasar la app a segundo plano (el sistema puede cerrarla);
 * - al salir de la hoja por cualquier vía (cierre animado, atrás, cambio de ruta).
 *
 * Los guardados van en fila, una por nota: dos seguidos nunca la crean dos veces. Antes de
 * enviar, lo escrito queda en sessionStorage hasta que la base lo confirma. Una nota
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
  /** true: ya se guardó al salir, o una acción dejó todo listo (no volver a guardar). */
  const doneRef = useRef(false)
  const [draftId] = useState(() => (recovered ? recoveredId : newDraftId()))
  const [line] = useState(() => openNoteLine(note?.id ?? draftId ?? newDraftId(), note))
  /** true: esta hoja tiene un borrador suyo que limpiar. */
  const ownsDraft = useRef(recovered)
  /** false: el navegador no dejó escribir el último borrador. */
  const draftStored = useRef(true)
  const fromDraft = useRef(recovered)
  const [firstKey] = useState(() => JSON.stringify(written))
  const touched = useRef(false)

  useEffect(() => (draftId === undefined ? undefined : holdDraft(draftId)), [draftId])

  /** Dónde puede estar el borrador: el de la nota y, si nació aquí, el de "nota nueva". */
  function draftSlots() {
    const id = line.saved?.id
    const slots = id ? [{ noteId: id as string | null, goalId: newGoalId, draftId }] : []
    if (note === null) slots.push({ noteId: null, goalId: newGoalId, draftId })
    return slots
  }
  const readDraft = () => draftSlots().map((s) => findNoteDraft(userId, s)).find((d) => d !== null) ?? null
  function removeDraft() {
    ownsDraft.current = false
    for (const s of draftSlots()) clearNoteDraft(userId, s.noteId, s.goalId, s.draftId)
  }
  /** La persona eligió recuperar el borrador: se limpia como cualquier otro rescate. */
  function adoptDraft() {
    fromDraft.current = true
    ownsDraft.current = true
  }
  function clearDraft() {
    if (ownsDraft.current) removeDraft()
  }
  const createdHere = note === null

  function remember(next: Note) {
    line.saved = next
    linkNoteLine(next.id, line)
    setSaved(next)
    onChange(next)
  }

  function draftOf(text: Written): NoteDraft {
    const base = line.saved
    const goalId = base ? base.goalId : newGoalId
    return { userId, noteId: base?.id ?? null, goalId, draftId, baseUpdatedAt: base?.updatedAt, ...text }
  }

  function writeDraft(text: Written) {
    // El texto cambia; lo que ya se envió sin respuesta se sigue recordando.
    const draft = { ...draftOf(text), sent: readDraft()?.sent }
    draftStored.current = saveNoteDraft(draft)
    if (!draftStored.current) return
    ownsDraft.current = true
    // Una nota nueva que ya se creó deja atrás el borrador de "nota nueva".
    if (draft.noteId !== null && note === null) clearNoteDraft(userId, null, newGoalId, draftId)
  }

  /** Tras confirmar `result`: el borrador igual sobra; uno más nuevo pasa a apoyarse en esta versión. */
  function settleDraft(result: Note, before: Note | null) {
    const draft = readDraft()
    if (!draft) return
    if (sameNoteText(result, cleanContent(draft))) {
      removeDraft()
    } else if (draft.baseUpdatedAt === before?.updatedAt) {
      const next = { ...draft, noteId: result.id, baseUpdatedAt: result.updatedAt, sent: undefined }
      if (saveNoteDraft(next) && draft.noteId === null) clearNoteDraft(userId, null, newGoalId, draftId)
    }
  }

  /**
   * Guarda (crea o actualiza) y devuelve la nota; null si es nueva y está vacía.
   * `keepBlank`: una nota creada aquí no se vacía en la base mientras se edita
   * (se borra al salir si queda así).
   */
  function ensureSaved(text: Written = written, keepBlank = false): Promise<Note | null> {
    // Sin tocar no hay nada propio que enviar: repetir lo leído pisaría lo que aún hace fila.
    if (!fromDraft.current && !touched.current && JSON.stringify(text) === firstKey) {
      return line.queue.then(() => line.saved)
    }
    const content = cleanContent(text)
    const blank = isBlankNote(content)
    const known = line.saved
    // Se decide antes de encolar: con la red colgada la fila puede no avanzar nunca.
    if (blank && createdHere) {
      // Borrar todo el texto rescatado también es descartarlo.
      if (known === null) clearDraft()
    } else if (line.pending === 0 && !line.doubtful && known !== null && sameNoteText(known, content)) {
      clearDraft()
    } else {
      writeDraft(text)
    }
    line.pending++
    const run = line.queue.then(async () => {
      const before = line.saved
      if (before === null && blank) return null
      if (before !== null && !line.doubtful && sameNoteText(before, content)) {
        settleDraft(before, before)
        return before
      }
      if (before !== null && keepBlank && blank && createdHere) return before
      setStatus('saving')
      const pending = readDraft()
      const sent = [...(pending?.sent ?? []), ...(line.sent ?? [])]
      if (pending) saveNoteDraft({ ...pending, sent: [...(pending.sent ?? []), content].slice(-MAX_SENT) })
      line.sent = [...(line.sent ?? []), content].slice(-MAX_SENT)
      const id = isUuid(draftId) ? draftId : undefined
      const result = before === null
        ? await createNote(userId, { ...content, id, goalId: newGoalId, sent })
        : await saveNoteText(before, content, sent).catch((err: unknown) => keepBoth(err, before, content, sent))
      line.doubtful = false
      line.sent = undefined
      remember(result)
      setStatus('saved')
      settleDraft(result, before)
      return result
    })
    line.queue = run
      .catch(() => {
        line.doubtful = true
      })
      .finally(() => {
        line.pending--
      })
    return run
  }

  /** La nota cambió en otro dispositivo: aquella versión se queda y lo escrito aquí sigue en una nota aparte. */
  async function keepBoth(err: unknown, before: Note, content: NoteText, sent: NoteText[]): Promise<Note> {
    if (!(err instanceof NoteChangedError)) throw err
    const { goalId, place, area } = err.current
    line.copyId ??= crypto.randomUUID?.()
    const copy = await createNote(userId, { ...content, id: line.copyId, goalId, place, area, sent })
    line.copyId = undefined
    clearNoteDraft(userId, before.id, before.goalId)
    onChange(err.current)
    toast('Esta nota cambió en otro dispositivo. Lo que escribiste quedó en una nota aparte.', 'warning')
    return copy
  }

  /** Guardado que no espera nadie: si falla, el borrador ya está escrito. */
  function persist(text: Written, keepBlank: boolean, onFail?: (rescued: boolean, gone: boolean) => void) {
    if (locked) return
    ensureSaved(text, keepBlank).catch((err: unknown) => {
      setStatus('error')
      const gone = err instanceof NoteGoneError
      // Fuera de la lista, la pantalla ofrece el borrador como nota nueva.
      if (gone && line.saved) onRemove(line.saved.id)
      onFail?.(draftStored.current, gone)
    })
  }

  // --- Automático -------------------------------------------------------------
  const writtenKey = JSON.stringify(written)
  const writtenRef = useRef(written)
  const persistRef = useRef(persist)
  // Los temporizadores y el desmontaje leen lo último escrito, no lo del primer render.
  useEffect(() => {
    writtenRef.current = written
    persistRef.current = persist
  })
  useEffect(() => {
    // Abrir la hoja no es escribir: sin cambios no hay nada que guardar.
    if (writtenKey === firstKey && !touched.current) return
    touched.current = true
    const t = window.setTimeout(() => {
      if (!doneRef.current) persistRef.current(writtenRef.current, true)
    }, AUTOSAVE_MS)
    return () => window.clearTimeout(t)
  }, [writtenKey, firstKey])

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
      void line.queue.then(async () => {
        const current = line.saved
        if (current === null) return
        await deleteNote(current.id)
        line.saved = null
        onRemove(current.id)
      }).catch(() => undefined)
      clearDraft()
      return
    }
    persist(text, false, (rescued, gone) => {
      const lost = 'No pudimos guardar la nota y este navegador no permite conservar una copia.'
      const kept = gone
        ? 'Esa nota se eliminó en otro dispositivo. Puedes recuperar tu texto como nota nueva.'
        : 'No pudimos guardar la nota. La recuperamos al abrirla de nuevo.'
      toast(rescued ? kept : lost, 'warning')
    })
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
