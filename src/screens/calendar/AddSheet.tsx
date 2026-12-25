import type { Task } from '@/lib/types'
import { formatWeekdayInline } from '@/lib/date'
import { WeekSuggestions } from '@/screens/calendar/WeekSuggestions'
import { IconCalendar, IconCheck, IconClose, IconPlay } from '@/components/icons'
import { Sheet } from '@/components/Sheet'

/** Hoja del "+": una tarea, un evento propio o una sesión espontánea para una meta. */
export function AddSheet({
  date,
  canPlanSession,
  onTask,
  onEvent,
  onSession,
  onClose,
  weekTasks = [],
  onPickTask,
}: Readonly<{
  date: string
  /** Solo hoy/futuro con metas activas. */
  canPlanSession: boolean
  /** Ausente en días pasados: una tarea se anota para hacerla. */
  onTask?: () => void
  onEvent: () => void
  onSession: () => void
  onClose: () => void
  /** Tareas de la semana sin día que se pueden poner en este día. */
  weekTasks?: Task[]
  onPickTask?: (t: Task) => void
}>) {
  return (
    <Sheet onClose={onClose} label="¿Qué agregas?">
      {(close) => (
        <>
          <div className="row row--between">
            <h2 style={{ fontSize: 'var(--fs-lg)' }}>¿Qué agregas?</h2>
            <button type="button" className="iconbtn iconbtn--sm" onClick={close} aria-label="Cerrar">
              <IconClose />
            </button>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            Para el {formatWeekdayInline(date)}.
          </p>
          {onPickTask && <WeekSuggestions tasks={weekTasks} onPick={onPickTask} />}
          <div className="stack stack--sm">
            {onTask && (
              <button type="button" className="btn btn--ghost btn--block" onClick={onTask}>
                <IconCheck size={16} /> Tarea
              </button>
            )}
            <button type="button" className="btn btn--ghost btn--block" onClick={onEvent}>
              <IconCalendar size={16} /> Evento
            </button>
            {canPlanSession && (
              <button type="button" className="btn btn--ghost btn--block" onClick={onSession}>
                <IconPlay size={16} /> Sesión para una meta
              </button>
            )}
          </div>
        </>
      )}
    </Sheet>
  )
}
