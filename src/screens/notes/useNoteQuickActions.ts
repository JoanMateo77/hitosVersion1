import type { Note } from '@/lib/types'
import { useToast } from '@/app/toast'
import { setNoteArchived, setNotePinned } from '@/services/notes'
import { noteErrorMessage } from '@/screens/notes/noteUi'

/** Fijar y archivar desde la tarjeta: se ve al instante y vuelve si no se guardó. */
export function useNoteQuickActions(upsert: (note: Note) => void) {
  const { toast } = useToast()

  async function apply(before: Note, shown: Note, save: () => Promise<Note>, done?: () => void) {
    upsert(shown)
    try {
      upsert(await save())
      done?.()
    } catch (err) {
      upsert(before)
      toast(noteErrorMessage(err, 'No se pudo guardar el cambio.'), 'warning')
    }
  }

  function togglePin(note: Note) {
    const pinned = !note.pinned
    void apply(note, { ...note, pinned }, () => setNotePinned(note.id, pinned))
  }

  function setArchived(note: Note, archived: boolean, undoable = true) {
    const archivedAt = archived ? new Date().toISOString() : null
    const next = { ...note, archivedAt }
    void apply(note, next, () => setNoteArchived(note.id, archived), () => {
      if (!undoable) return
      toast(archived ? 'Nota archivada' : 'Nota recuperada', 'default', {
        action: { label: 'Deshacer', onAction: () => setArchived(next, !archived, false) },
      })
    })
  }

  return { togglePin, setArchived }
}
