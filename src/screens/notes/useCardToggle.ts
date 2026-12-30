import { useEffect, useRef, useState } from 'react'
import { useToast } from '@/app/toast'
import type { Note } from '@/lib/types'
import { NoteChangedError, saveNoteText } from '@/services/notes'
import { createCardToggleQueue } from '@/screens/notes/cardToggleQueue'

/** Marcar un elemento desde la tarjeta, sin abrir la nota (ver cardToggleQueue). */
export function useCardToggle(upsert: (note: Note) => void) {
  const { toast } = useToast()
  const upsertRef = useRef(upsert)
  const toastRef = useRef(toast)
  useEffect(() => {
    upsertRef.current = upsert
    toastRef.current = toast
  })
  const [queue] = useState(() =>
    createCardToggleQueue(
      (base, items) => saveNoteText(base, { title: base.title, body: base.body, items }),
      (note) => upsertRef.current(note),
      (err) =>
        toastRef.current(
          err instanceof NoteChangedError ? err.message : 'No se pudo guardar la marca. Inténtalo de nuevo.',
          'warning',
        ),
    ),
  )
  return queue.toggle
}
