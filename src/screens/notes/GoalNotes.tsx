import { LoadError } from '@/components/LoadError'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSession } from '@/app/session'
import type { Goal, Note } from '@/lib/types'
import { listNotes } from '@/services/notes'
import { useOnAppReturn } from '@/hooks/useOnAppReturn'
import { listGoals } from '@/services/goals'
import { notesForGoal } from '@/domain/notes'
import { IconPlus } from '@/components/icons'
import { NoteRow } from '@/screens/notes/NoteRow'
import { NoteSheet } from '@/screens/notes/NoteSheet'
import { reconcileNewDrafts } from '@/screens/notes/useNoteSave'
import { NoteUnsavedText } from '@/screens/notes/NoteUnsavedText'
import { useOrphanDraft } from '@/screens/notes/useOrphanDraft'
import { useCardToggle } from '@/screens/notes/useCardToggle'
import { useNoteQuickActions } from '@/screens/notes/useNoteQuickActions'
import { noteErrorMessage } from '@/screens/notes/noteUi'
import '@/styles/notes.css'

/**
 * Sección "Notas" del detalle de una meta: las notas archivadas a esta meta y
 * "+ Nota" para crear una que ya nace vinculada. Carga lo suyo aparte para no
 * frenar el detalle; si falla, lo dice en su sección con "Reintentar".
 */
export function GoalNotes({ goalId }: Readonly<{ goalId: string }>) {
  const { userId } = useSession()
  const [notes, setNotes] = useState<Note[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  // undefined = cerrada; null = nota nueva; Note = editar.
  const [open, setOpen] = useState<Note | null | undefined>(undefined)

  // Al volver a la app se recarga: otro dispositivo pudo cambiar las notas.
  const [reload, setReload] = useState(0)
  useOnAppReturn(() => setReload((n) => n + 1))

  useEffect(() => {
    let active = true
    Promise.all([listNotes(userId), listGoals(userId).catch(() => [] as Goal[])])
      .then(([loadedNotes, loadedGoals]) => {
        if (!active) return
        reconcileNewDrafts(userId, loadedNotes)
        setNotes(loadedNotes)
        setGoals(loadedGoals)
        setLoaded(true)
        setLoadError(null)
      })
      .catch((err: unknown) => {
        if (active) setLoadError(noteErrorMessage(err, 'No se pudieron cargar las notas de esta meta.'))
      })
    return () => {
      active = false
    }
  }, [userId, reload])

  const mine = useMemo(() => notesForGoal(notes, goalId), [notes, goalId])

  const upsert = useCallback((note: Note) => {
    setNotes((prev) =>
      prev.some((n) => n.id === note.id)
        ? prev.map((n) => (n.id === note.id ? note : n))
        : [note, ...prev],
    )
  }, [])
  const toggleItem = useCardToggle(upsert)
  const { togglePin, setArchived } = useNoteQuickActions(upsert)
  const [swiped, setSwiped] = useState<string | null>(null)

  const { orphan, recover, discard } = useOrphanDraft(loaded ? notes : null, open !== undefined, goalId)

  return (
    <div>
      <div className="section-head">
        <h2 className="section-title">Notas</h2>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(null)}>
          <IconPlus size={16} /> Nota
        </button>
      </div>
      {loadError && <LoadError message={loadError} onRetry={() => setReload((n) => n + 1)} />}
      {orphan && (
        <NoteUnsavedText
          deleted
          draft={orphan}
          onRecover={() => recover(goalId) && setOpen(null)}
          onDiscard={discard}
        />
      )}
      {mine.length === 0 ? (
        !loadError && (
        <p className="small muted">Ideas, enlaces o pendientes de esta meta, a mano.</p>
        )
      ) : (
        <ul className="notes-list">
          {mine.map((note) => (
            <li key={note.id}>
              <NoteRow
                note={note}
                goals={goals}
                withPlace={false}
                open={swiped === note.id}
                onOpenChange={(next) => setSwiped((cur) => (next ? note.id : cur === note.id ? null : cur))}
                onPin={() => togglePin(note)}
                onArchive={() => setArchived(note, true)}
                onOpen={() => setOpen(note)}
                onToggleItem={(index) => toggleItem(note, index)}
              />
            </li>
          ))}
        </ul>
      )}
      {open !== undefined && (
        <NoteSheet
          note={open}
          newGoalId={goalId}
          goals={goals}
          onChange={upsert}
          onRemove={(id) => setNotes((prev) => prev.filter((n) => n.id !== id))}
          onClose={() => setOpen(undefined)}
        />
      )}
    </div>
  )
}
