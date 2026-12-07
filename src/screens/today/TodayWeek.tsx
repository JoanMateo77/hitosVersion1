import { useState, type CSSProperties } from 'react'
import type { NicheId, Task } from '@/lib/types'
import { dueLabel, dueState, type WeekLoad } from '@/domain/weekTasks'
import { looseArea } from '@/domain/looseArea'
import { formatDuration } from '@/domain/timeFormat'
import { IconPlus } from '@/components/icons'
import { DragHandle, type DragHandleProps } from '@/screens/tasks/DragHandle'
import '@/styles/tasks.css'

/** Filas visibles antes de "Ver las N": la sección no debe alargar Hoy. */
const PREVIEW = 3
/** Una barra llena equivale a 2 h; lo más largo se topa ahí. */
const FULL_BAR_MIN = 120

function areaStyle(area: NicheId | undefined): CSSProperties | undefined {
  return area ? ({ '--c': `var(--niche-${area})` } as CSSProperties) : undefined
}

/** La semana repartida por área según lo estimado; lo que no tiene área va en gris. */
function areaShares(tasks: Task[]): { area: NicheId | undefined; min: number }[] {
  const byArea = new Map<NicheId | undefined, number>()
  for (const t of tasks) {
    if (!t.durationMin) continue
    const area = looseArea(t.title, t.area)
    byArea.set(area, (byArea.get(area) ?? 0) + t.durationMin)
  }
  return [...byArea].map(([area, min]) => ({ area, min }))
}

function WeekMeter({ tasks, load }: Readonly<{ tasks: Task[]; load: WeekLoad }>) {
  const shares = areaShares(tasks)
  const count = load.count === 1 ? '1 tarea' : `${load.count} tareas`
  if (load.estimatedMin === 0) {
    return (
      <li className="wk-meter">
        <span className="wk-meter__text">
          <b>{count}</b>
          <small>por ubicar, sin tiempo estimado</small>
        </span>
      </li>
    )
  }
  return (
    <li className="wk-meter">
      <span className="wk-meter__text">
        <b>{formatDuration(load.estimatedMin)}</b>
        <small>por ubicar en {count}</small>
      </span>
      <span className="wk-meter__bar" aria-hidden="true">
        {shares.map((s) => (
          <i key={s.area ?? 'none'} style={{ ...areaStyle(s.area), flexGrow: s.min }} />
        ))}
      </span>
    </li>
  )
}

function WeekRow({
  task,
  today,
  onOpen,
  onToday,
  dragHandle,
}: Readonly<{
  task: Task
  today: string
  onOpen: (t: Task) => void
  onToday: (t: Task) => void
  dragHandle?: (taskId: string) => DragHandleProps
}>) {
  const area = looseArea(task.title, task.area)
  const due = dueLabel(task, today)
  const urgent = ['today', 'overdue'].includes(dueState(task, today))
  return (
    <li className={`wk-row${dragHandle ? ' wk-row--drag' : ''}`} style={areaStyle(area)} data-drag-row>
      {dragHandle && <DragHandle {...dragHandle(task.id)} />}
      <button type="button" className="wk-row__open" onClick={() => onOpen(task)}>
        <span className={`wk-row__dot${area ? '' : ' wk-row__dot--none'}`} aria-hidden="true" />
        <span className="wk-row__text">
          <span className="wk-row__title">{task.title}</span>
          {due && <span className={`wk-row__due${urgent ? ' wk-row__due--urgent' : ''}`}>{due}</span>}
        </span>
        {task.durationMin ? (
          <span className="wk-len">
            <span>{formatDuration(task.durationMin)}</span>
            <i style={{ width: `${Math.min(100, (task.durationMin / FULL_BAR_MIN) * 100)}%` }} aria-hidden="true" />
          </span>
        ) : (
          <span className="wk-len wk-len--none">sin tiempo</span>
        )}
      </button>
      <button
        type="button"
        className="wk-row__today"
        aria-label={`Hacer "${task.title}" hoy`}
        onClick={() => onToday(task)}
      >
        Hoy
      </button>
    </li>
  )
}

/** Tareas de la semana pasada que quedaron sin hacer: traerlas o descartarlas. */
function LeftoversRow({ tasks, onBring, onDismiss }: Readonly<{ tasks: Task[]; onBring: () => void; onDismiss: () => void }>) {
  return (
    <li className="wk-leftovers">
      <span className="wk-row__text">
        <span className="wk-row__title">
          {tasks.length === 1 ? '1 tarea de la semana pasada' : `${tasks.length} tareas de la semana pasada`}
        </span>
        <span className="wk-leftovers__list">{tasks.map((t) => t.title).join(' · ')}</span>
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

/** "Esta semana": lo que tiene que salir en la semana, sin día, a un toque de pasar a hoy. */
export function TodayWeek({
  tasks,
  load,
  today,
  leftovers,
  onAdd,
  onOpen,
  onToday,
  onBringLeftovers,
  onDismissLeftovers,
  dragHandle,
}: Readonly<{
  tasks: Task[]
  load: WeekLoad
  today: string
  leftovers: Task[]
  onAdd: () => void
  onOpen: (t: Task) => void
  onToday: (t: Task) => void
  onBringLeftovers: () => void
  onDismissLeftovers: () => void
  dragHandle?: (taskId: string) => DragHandleProps
}>) {
  const [expanded, setExpanded] = useState(false)
  const visible = expanded ? tasks : tasks.slice(0, PREVIEW)
  const hidden = tasks.length - PREVIEW

  return (
    <section className="today-section" aria-label="Esta semana">
      <div className="today-later__head">
        <span className="section-title">Esta semana</span>
        <span className="wk-head__actions">
          {hidden > 0 && (
            <button type="button" className="btn--link wk-head__more" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
              {expanded ? 'Ver menos' : `Ver las ${tasks.length}`}
            </button>
          )}
          <button type="button" className="today-later__add" aria-label="Anotar una tarea para esta semana" onClick={onAdd}>
            <IconPlus size={16} />
          </button>
        </span>
      </div>
      <ul className="today-list" data-drop="week">
        {leftovers.length > 0 && (
          <LeftoversRow tasks={leftovers} onBring={onBringLeftovers} onDismiss={onDismissLeftovers} />
        )}
        {tasks.length > 0 && <WeekMeter tasks={tasks} load={load} />}
        {visible.map((t) => (
          <WeekRow key={t.id} task={t} today={today} onOpen={onOpen} onToday={onToday} dragHandle={dragHandle} />
        ))}
        {tasks.length === 0 && leftovers.length === 0 && (
          <li className="wk-empty">
            <button type="button" className="wk-empty__btn" onClick={onAdd}>
              <span className="wk-empty__plus" aria-hidden="true">
                <IconPlus size={16} />
              </span>
              <span className="wk-row__text">
                <span className="wk-row__title">Anota lo que debe salir esta semana</span>
                <span className="wk-leftovers__list">Sin decidir el día. Lo pasas a hoy cuando te sirva.</span>
              </span>
            </button>
          </li>
        )}
      </ul>
    </section>
  )
}
