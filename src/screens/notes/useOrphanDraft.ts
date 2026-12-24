import { useEffect, useState } from 'react'
import { useSession } from '@/app/session'
import type { Note } from '@/lib/types'
import { clearNoteDraft, listNoteDrafts, reassignNoteDraft, type NoteDraft } from '@/lib/noteDraft'
import { noteExists } from '@/services/notes'

const hasText = (d: NoteDraft) => d.title.trim() !== '' || d.body.trim() !== '' || (d.items ?? []).some((i) => i.text.trim() !== '')

/**
 * Borrador de una nota que ya no existe: ninguna otra hoja volvería a mostrarlo.
 * `listed` es null mientras las notas no hayan cargado.
 */
export function useOrphanDraft(listed: Note[] | null, sheetOpen: boolean, goalId?: string) {
  const { userId } = useSession()
  const [orphan, setOrphan] = useState<NoteDraft | null>(null)
  const [handled, setHandled] = useState(0)

  useEffect(() => {
    if (listed === null || sheetOpen) return
    let active = true
    const missing = listNoteDrafts(userId).filter(
      (d) => d.noteId !== null && hasText(d) && (goalId === undefined || d.goalId === goalId) && !listed.some((n) => n.id === d.noteId),
    )
    async function firstGone() {
      for (const d of missing) {
        if (!(await noteExists(userId, d.noteId!))) return d
      }
      return null
    }
    firstGone()
      .then((found) => active && setOrphan(found))
      .catch(() => active && setOrphan(null))
    return () => {
      active = false
    }
  }, [userId, listed, sheetOpen, goalId, handled])

  function next() {
    setOrphan(null)
    setHandled((n) => n + 1)
  }

  return {
    orphan: sheetOpen ? null : orphan,
    /** Deja el texto listo para la hoja de nota nueva de `target`; false si el navegador no dejó. */
    recover(target: string | null): boolean {
      if (!orphan?.noteId || !reassignNoteDraft(userId, orphan.noteId, target)) return false
      next()
      return true
    },
    discard() {
      if (!orphan) return
      clearNoteDraft(userId, orphan.noteId, orphan.goalId, orphan.draftId)
      next()
    },
  }
}
