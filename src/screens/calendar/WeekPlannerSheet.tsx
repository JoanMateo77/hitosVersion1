import { useState, type CSSProperties } from 'react'
import type { Task } from '@/lib/types'
import { assignedMinutes, loadLabel, WEEK_MESSAGE_MAX, type WeekPlanContext, type WeekPlanDay, type WeekPlanReply } from '@/domain/weekPlan'
import { weekTasksForAi } from '@/screens/calendar/dayPlannerItems'
import { looseArea } from '@/domain/looseArea'
import { requestWeekPlan } from '@/services/goalPlan'
import { formatDuration, formatWeekday } from '@/lib/date'
import { Sheet } from '@/components/Sheet'
import { CoachComposer } from '@/components/coach/CoachChatView'
import { IconClose, IconSparkle } from '@/components/icons'
import '@/styles/weekPlan.css'

/**
 * "Repartir la semana con IA": la IA propone en qué día va cada tarea sin día,
 * la app descarta lo que pasa del plazo y la persona acepta día por día (con
 * deshacer). Las horas las pone después "Organizar el día".
 * Spec: docs/superpowers/specs/2026-12-01-tareas-semana-y-tiempo-design.md §7.3
 */
export function WeekPlannerSheet({
  today,
  tasks,
  days,
  onAssign,
  onUnassign,
  onClose,
}: Readonly<{
  today: string
  /** Tareas de la semana sin día. */
  tasks: Task[]
  /** Días que quedan, con sus minutos libres y lo ya ubicado. */
  days: WeekPlanDay[]
  onAssign: (task: Task, date: string) => Promise<void>
  onUnassign: (task: Task) => Promise<void>
  onClose: () => void
}>) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [proposal, setProposal] = useState<WeekPlanReply | null>(null)
  const [saving, setSaving] = useState<string | null>(null)
  // Días aceptados → tareas que se movieron (para deshacer exactamente eso).
  const [accepted, setAccepted] = useState<Map<string, Task[]>>(new Map())
  const byId = new Map(tasks.map((t) => [t.id, t]))
  // Lo ya aceptado sale de "tasks" (ya tiene día): se recuerda para seguir mostrándolo.
  const [known] = useState(() => new Map(tasks.map((t) => [t.id, t])))
  const ctxTasks = weekTasksForAi(tasks)

  /** Devuelve false si la IA no respondió. */
  async function ask(message: string): Promise<boolean> {
    if (pending || tasks.length === 0) return false
    setPending(true)
    setError(null)
    try {
      const ctx: WeekPlanContext = { today, days, tasks: ctxTasks, message }
      setProposal(await requestWeekPlan(ctx))
      setAccepted(new Map())
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos repartir tu semana ahora.')
      return false
    } finally {
      setPending(false)
    }
  }

  async function accept(date: string, list: Task[]) {
    setSaving(date)
    setError(null)
    const done: Task[] = []
    try {
      for (const t of list) {
        await onAssign(t, date)
        done.push(t)
      }
    } catch {
      setError('No se pudo guardar todo el día. Lo que sí quedó lo puedes deshacer.')
    } finally {
      if (done.length > 0) setAccepted((prev) => new Map(prev).set(date, done))
      setSaving(null)
    }
  }

  async function undo(date: string) {
    const list = accepted.get(date) ?? []
    setSaving(date)
    setError(null)
    try {
      for (const t of list) await onUnassign(t)
      setAccepted((prev) => {
        const next = new Map(prev)
        next.delete(date)
        return next
      })
    } catch {
      setError('No se pudo deshacer todo. Revisa la bandeja "Sin día".')
    } finally {
      setSaving(null)
    }
  }

  const groups = days
    .map((d) => ({
      day: d,
      items: (proposal?.assignments ?? [])
        .filter((a) => a.date === d.date)
        .flatMap((a) => {
          const task = byId.get(a.taskId) ?? known.get(a.taskId)
          return task ? [{ task, reason: a.reason }] : []
        }),
    }))
    .filter((g) => g.items.length > 0)

  return (
    <Sheet onClose={onClose} label="Repartir la semana" panelClassName="stack stack--lg dayplan" side guard={() => saving === null}>
      {(close) => (
        <>
          <div className="row row--between dayplan-head">
            <h2 style={{ fontSize: 'var(--fs-lg)' }}>Repartir la semana</h2>
            <button type="button" className="iconbtn iconbtn--sm" onClick={close} aria-label="Cerrar">
              <IconClose />
            </button>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            La IA propone un día para cada tarea sin día según su plazo y el espacio libre. Aceptas día por día; las horas las
            pones después.
          </p>

          {!proposal && (
            <button type="button" className="btn btn--ai btn--block" disabled={pending} onClick={() => void ask('')}>
              <IconSparkle size={16} /> {pending ? 'Repartiendo…' : `Proponer un reparto (${tasks.length} ${tasks.length === 1 ? 'tarea' : 'tareas'})`}
            </button>
          )}
          <CoachComposer
            onSend={ask}
            disabled={pending || saving !== null}
            maxLength={WEEK_MESSAGE_MAX}
            label="Algo a tener en cuenta"
            placeholder={proposal ? 'Pide otro reparto: «el jueves no puedo»…' : 'Opcional: «el jueves no puedo», «lo pesado al inicio»…'}
          />

          {error && <output className="small dayplan-error">{error}</output>}

          {proposal && (
            <section className="stack stack--sm" aria-label="Reparto propuesto">
              <p className="coach-msg coach-msg--coach" aria-live="polite" style={{ margin: 0 }}>
                {proposal.reply}
              </p>
              {proposal.notes.length > 0 && (
                <ul className="dayplan-assumptions">
                  {proposal.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              )}
              {groups.length === 0 && <p className="small muted">No hay nada que repartir con lo que quedó.</p>}
              {groups.map(({ day, items }) => {
                const used = assignedMinutes(proposal.assignments, ctxTasks, day.date)
                const isAccepted = accepted.has(day.date)
                const label = day.date === today ? 'Hoy' : formatWeekday(day.date)
                return (
                  <div key={day.date} className="wplan-day" aria-label={label} role="group">
                    <div className="wplan-day__head">
                      <span className="wplan-day__name">{label}</span>
                      <span className={`wplan-day__load${used > day.freeMin ? ' wplan-day__load--over' : ''}`}>
                        {loadLabel(used, day.freeMin)}
                      </span>
                    </div>
                    {items.map(({ task, reason }) => (
                      <div
                        key={task.id}
                        className="dayplan-card"
                        style={{ '--niche': `var(--niche-${looseArea(task.title, task.area)})` } as CSSProperties}
                      >
                        <div className="dayplan-card__main dayplan-card__main--static">
                          <span className="dayplan-card__tag">{task.durationMin ? formatDuration(task.durationMin) : 'Sin tiempo'}</span>
                          <span className="dayplan-card__title">{task.title}</span>
                          {reason && <span className="dayplan-card__time">{reason}</span>}
                        </div>
                      </div>
                    ))}
                    {isAccepted ? (
                      <div className="row row--sm">
                        <span className="small wplan-day__ok">Quedó en el día.</span>
                        <button type="button" className="btn--link" disabled={saving !== null} onClick={() => void undo(day.date)}>
                          Deshacer
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        disabled={saving !== null || pending}
                        onClick={() => void accept(day.date, items.map((i) => i.task))}
                      >
                        {saving === day.date ? 'Guardando…' : `Aceptar ${day.date === today ? 'hoy' : `el ${label.split(',')[0].toLowerCase()}`}`}
                      </button>
                    )}
                  </div>
                )
              })}
            </section>
          )}
        </>
      )}
    </Sheet>
  )
}
