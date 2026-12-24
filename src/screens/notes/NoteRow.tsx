import type { Goal, Note } from '@/lib/types'
import { SwipeRow } from '@/components/SwipeRow'
import { IconArchive, IconPin } from '@/components/icons'
import { NoteCard } from '@/screens/notes/NoteCard'

/** Tarjeta que se desliza a la izquierda para fijar o archivar sin abrirla. */
export function NoteRow({
  note,
  goals,
  withPlace,
  fresh,
  open,
  onOpenChange,
  onOpen,
  onToggleItem,
  onPin,
  onArchive,
}: Readonly<{
  note: Note
  goals: Goal[]
  withPlace?: boolean
  fresh?: boolean
  /** Deslizada, con las acciones a la vista (una sola a la vez). */
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpen: () => void
  onToggleItem: (index: number) => void
  onPin: () => void
  onArchive: () => void
}>) {
  const archived = note.archivedAt !== null
  return (
    <div className="note-swipe">
      <SwipeRow
        open={open}
        onOpenChange={onOpenChange}
        actions={[
          ...(archived
            ? []
            : [
                {
                  key: 'pin',
                  label: note.pinned ? 'Soltar' : 'Fijar',
                  icon: <IconPin size={20} />,
                  onAction: onPin,
                },
              ]),
          {
            key: 'archive',
            label: archived ? 'Recuperar' : 'Archivar',
            icon: <IconArchive size={20} />,
            onAction: onArchive,
          },
        ]}
      >
        <NoteCard
          note={note}
          goals={goals}
          withPlace={withPlace}
          fresh={fresh}
          onOpen={onOpen}
          onToggleItem={onToggleItem}
        />
      </SwipeRow>
    </div>
  )
}
