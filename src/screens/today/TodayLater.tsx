import type { ReactNode } from 'react'
import type { Goal, Habit, Session, Task } from '@/lib/types'
import type { LaterItem } from '@/domain/today'
import { goalAccent } from '@/lib/goalAccent'
import { addDays } from '@/lib/date'
import { DragHandle, type DragHandleProps } from '@/screens/tasks/DragHandle'
import { nicheAccent } from '@/lib/nicheAccent'
import { Disclosure } from '@/components/Disclosure'
import { Hint } from '@/components/Hint'
import { HabitIcon } from '@/components/HabitIcon'
import { NicheIcon } from '@/components/NicheGlyph'
import { IconBriefcase, IconCalendar, IconCheck, IconChevronRight, IconClock, IconClose, IconFlame, IconPlus } from '@/components/icons'

function laterGlyph(kind: LaterItem['kind']) {
  if (kind === 'session') return <IconBriefcase size={15} />
  if (kind === 'habit') return <IconFlame size={16} />
  if (kind === 'task') return <IconCheck size={16} />
  return <IconCalendar size={16} />
}

/**
 * El hábito muestra su propio azulejo de identidad (icono + color); la sesión,
 * el color del área de su meta; tareas y eventos, su glifo con el color de su área.
 */
function ItemGlyph({ item, habit, goal }: Readonly<{ item: LaterItem; habit?: Habit; goal?: Goal }>) {
  if (habit) return <HabitIcon habit={habit} size="sm" />
  if (goal) {
    return (
      <span className="today-item__glyph today-item__glyph--goal" style={goalAccent(goal)} aria-hidden="true">
        <NicheIcon area={goal.area} size={16} />
      </span>
    )
  }
  return (
    <span
      className={`today-item__glyph${item.area ? ' today-item__glyph--goal' : ''}`}
      style={item.area ? nicheAccent(item.area) : undefined}
      aria-hidden="true"
    >
      {laterGlyph(item.kind)}
    </span>
  )
}

interface SessionActionsProps {
  item: LaterItem
  session: Session
  onResume: (session: Session) => void
  onReopen: (session: Session) => void
  onOpen: (session: Session) => void
}

/**
 * Una sesión (25 min, 1 h…) no se cierra con un toque: se abre y se cumple con
 * el cronómetro. Hecha o "no pude": "Deshacer"; parcial: "Retomar".
 */
function SessionActions({ item, session, onResume, onReopen, onOpen }: Readonly<SessionActionsProps>) {
  return (
    <>
      {session.status === 'partial' && (
        <button type="button" className="btn--link today-item__link" onClick={() => onResume(session)}>
          Retomar
        </button>
      )}
      {(session.status === 'done' || session.status === 'missed') && (
        <button type="button" className="btn--link today-item__link" onClick={() => onReopen(session)}>
          Deshacer
        </button>
      )}
      {item.done ? (
        <span
          className={`today-item__check today-item__check--static${item.missed ? ' today-item__check--missed' : ' today-item__check--done'}`}
          aria-hidden="true"
        >
          {item.missed ? <IconClose size={14} /> : <IconCheck size={14} />}
        </span>
      ) : (
        <button
          type="button"
          className="today-item__open"
          aria-label={`Abrir la sesión "${item.title}"`}
          onClick={() => onOpen(session)}
        >
          <IconChevronRight size={16} />
        </button>
      )}
    </>
  )
}

/** Lo que hace falta para pintar y operar una fila de "Más tarde hoy". */
export interface LaterLookup {
  sessionOf: (id: string) => Session | undefined
  habitOf: (id: string) => Habit | undefined
  goalOf: (id: string) => Goal | undefined
  /** Marca o desmarca un hábito, una tarea o un evento. */
  onToggle: (item: LaterItem) => void
  onResume: (session: Session) => void
  onReopen: (session: Session) => void
  onOpen: (session: Session) => void
  /** Abre la hoja de una tarea para editar su día, hora, tiempo o plazo. */
  onOpenTask: (taskId: string) => void
  /** Asa para arrastrar una tarea a "Esta semana"; sin ella la fila no se arrastra. */
  dragHandle?: (taskId: string) => DragHandleProps
}

function LaterRow({ item, lookup }: Readonly<{ item: LaterItem; lookup: LaterLookup }>) {
  const session = item.kind === 'session' ? lookup.sessionOf(item.id) : undefined
  const habit = item.kind === 'habit' ? lookup.habitOf(item.id) : undefined
  const goal = session ? lookup.goalOf(session.goalId) : undefined
  return (
    <li className={`today-item${item.done && !item.missed ? ' today-item--done' : ''}`} data-drag-row={item.kind === 'task' ? '' : undefined}>
      {item.kind === 'task' && !item.done && lookup.dragHandle && <DragHandle {...lookup.dragHandle(item.id)} />}
      <ItemGlyph item={item} habit={habit} goal={goal} />
      {item.kind === 'task' ? (
        <button type="button" className="today-item__text today-item__text--btn" onClick={() => lookup.onOpenTask(item.id)}>
          <span className="today-item__title">{item.title}</span>
          <span className={`today-item__sub${item.urgent ? ' today-item__sub--urgent' : ''}`}>{item.subtitle}</span>
        </button>
      ) : (
        <span className="today-item__text">
          <span className="today-item__title">{item.title}</span>
          <span className="today-item__sub">{item.subtitle}</span>
        </span>
      )}
      {session ? (
        <SessionActions
          item={item}
          session={session}
          onResume={lookup.onResume}
          onReopen={lookup.onReopen}
          onOpen={lookup.onOpen}
        />
      ) : (
        <button
          type="button"
          className={`today-item__check${item.done ? ' today-item__check--done' : ''}`}
          aria-pressed={item.done}
          aria-label={item.done ? `Desmarcar "${item.title}"` : `Marcar "${item.title}" como hecho`}
          onClick={() => lookup.onToggle(item)}
        >
          {item.done && <IconCheck size={14} />}
        </button>
      )}
    </li>
  )
}

function laterRows(items: LaterItem[], lookup: LaterLookup): ReactNode {
  return items.map((item) => <LaterRow key={`${item.kind}:${item.id}`} item={item} lookup={lookup} />)
}

/** Tareas propias de días anteriores de esta semana que quedaron pendientes: traerlas o descartarlas. */
function EarlierRow({ tasks, today, onBring, onDismiss }: Readonly<{ tasks: Task[]; today: string; onBring: () => void; onDismiss: () => void }>) {
  const fromYesterday = tasks.every((t) => t.planDate === addDays(today, -1))
  const n = tasks.length
  const title = fromYesterday
    ? n === 1 ? '1 tarea de ayer' : `${n} tareas de ayer`
    : n === 1 ? '1 tarea de días anteriores' : `${n} tareas de días anteriores`
  return (
    <li className="today-item">
      <span className="today-item__glyph" aria-hidden="true">
        <IconClock size={16} />
      </span>
      <span className="today-item__text">
        <span className="today-item__title">{title}</span>
        <span className="today-item__sub">{tasks.map((t) => t.title).join(' · ')}</span>
      </span>
      <span className="today-item__links">
        <button type="button" className="btn--link today-item__link" onClick={onBring}>
          Traer
        </button>
        <button type="button" className="btn--link today-item__link" onClick={onDismiss}>
          Descartar
        </button>
      </span>
    </li>
  )
}

interface LaterSectionProps {
  pending: LaterItem[]
  done: LaterItem[]
  lookup: LaterLookup
  hasPartialSession: boolean
  today: string
  earlier: Task[]
  onBringEarlier: () => void
  onDismissEarlier: () => void
  onAdd: () => void
  /** Línea de capacidad: lo que suman las tareas frente al tiempo libre. */
  capacity?: string | null
}

/** "Pendiente de antes": lo de hoy cuya hora ya pasó y las tareas de días anteriores. */
function BeforeSection({
  late,
  lookup,
  today,
  earlier,
  onBringEarlier,
  onDismissEarlier,
}: Readonly<
  Pick<LaterSectionProps, 'lookup' | 'today' | 'earlier' | 'onBringEarlier' | 'onDismissEarlier'> & { late: LaterItem[] }
>) {
  return (
    <section className="today-section" aria-label="Pendiente de antes">
      <span className="section-title">Pendiente de antes</span>
      <ul className="today-list">
        {earlier.length > 0 && (
          <EarlierRow tasks={earlier} today={today} onBring={onBringEarlier} onDismiss={onDismissEarlier} />
        )}
        {laterRows(late, lookup)}
      </ul>
    </section>
  )
}

/** Lo del día: lo que se pasó de hora aparte, lo que falta en "Más tarde hoy" y lo hecho plegado. */
export function LaterSection({
  pending,
  done,
  lookup,
  hasPartialSession,
  today,
  earlier,
  onBringEarlier,
  onDismissEarlier,
  onAdd,
  capacity,
}: Readonly<LaterSectionProps>) {
  const late = pending.filter((i) => i.late)
  const upcoming = pending.filter((i) => !i.late)
  return (
    <>
      {(late.length > 0 || earlier.length > 0) && (
        <BeforeSection
          late={late}
          lookup={lookup}
          today={today}
          earlier={earlier}
          onBringEarlier={onBringEarlier}
          onDismissEarlier={onDismissEarlier}
        />
      )}
      <section className="today-section" aria-label="Más tarde hoy">
        <div className="today-later__head">
          <span className="section-title">Más tarde hoy</span>
          <button type="button" className="today-later__add" aria-label="Anotar una tarea para hoy" onClick={onAdd}>
            <IconPlus size={16} />
          </button>
        </div>

        {capacity && <p className="today-capacity">{capacity}</p>}

        <ul className="today-list" data-drop="today">
          {laterRows(upcoming, lookup)}
          {upcoming.length === 0 && (
            <li className="today-item today-item--empty">
              <span className="today-item__sub">Nada más por hoy</span>
            </li>
          )}
        </ul>

        {done.length > 0 && (
          <Disclosure summary={`${done.some((i) => i.missed) ? 'Cerrado hoy' : 'Hecho hoy'} · ${done.length}`}>
            <ul className="today-list">{laterRows(done, lookup)}</ul>
            {hasPartialSession && (
              <Hint id="session-partial-2026-06">
                Una sesión <strong>parcial</strong> cuenta lo que hiciste y no rompe tu racha. Puedes retomarla para
                completarla.
              </Hint>
            )}
          </Disclosure>
        )}
      </section>
    </>
  )
}
