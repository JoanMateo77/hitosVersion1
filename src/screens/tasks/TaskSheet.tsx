import { useState, type SubmitEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Task } from '@/lib/types'
import type { DayArea } from '@/domain/dayPlan'
import type { TaskPatch } from '@/services/tasks'
import { formatDuration } from '@/domain/timeFormat'
import { addDays, parseISO, startOfWeek } from '@/lib/date'
import { Sheet } from '@/components/Sheet'
import { useDiscardGuard } from '@/hooks/useDiscardGuard'
import { AreaColorPicker } from '@/screens/calendar/AreaColorPicker'
import { IconClose, IconTimer } from '@/components/icons'
import { spentLabel } from '@/domain/taskFocus'
import '@/styles/tasks.css'
import '@/styles/focus.css'

const DURATIONS = [15, 30, 45, 60, 90, 120]
const WEEK_LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
const WEEKDAY = new Intl.DateTimeFormat('es', { weekday: 'long' })

function Choice({ on, label, onClick, disabled, ariaLabel }: Readonly<{
  on: boolean
  label: string
  onClick: () => void
  disabled?: boolean
  ariaLabel?: string
}>) {
  return (
    <button
      type="button"
      className={`chip tsheet__chip${on ? ' chip--selected' : ''}`}
      aria-pressed={on}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
    >
      {label}
    </button>
  )
}

/** Lo que cambió entre la tarea y el borrador; vacío si no hay nada que guardar. */
function diff(task: Task, draft: Draft, weekStart: string): TaskPatch {
  const patch: TaskPatch = {}
  const title = draft.title.trim()
  if (title && title !== task.title) patch.title = title
  if (draft.planDate !== task.planDate) {
    patch.planDate = draft.planDate
    if (draft.planDate === null) patch.weekStart = task.weekStart ?? weekStart
  }
  const startTime = draft.planDate ? draft.startTime : null
  if (startTime !== task.startTime) patch.startTime = startTime
  if (draft.durationMin !== task.durationMin) patch.durationMin = draft.durationMin
  if (draft.dueDate !== task.dueDate) patch.dueDate = draft.dueDate
  if (draft.area !== task.area && draft.area !== null) patch.area = draft.area
  return patch
}

interface Draft {
  title: string
  planDate: string | null
  startTime: string | null
  durationMin: number | null
  dueDate: string | null
  area: DayArea | null
}

/**
 * Hoja de una tarea: cuándo (la semana o un día), hora, tiempo, plazo y área.
 * Sirve para las de hoy y para las de la semana.
 */
export function TaskSheet({
  task,
  today,
  weekAvailable,
  onSave,
  onToggleDone,
  onDelete,
  onClose,
}: Readonly<{
  task: Task
  today: string
  /** Sin la migración 0023 solo se editan título y área. */
  weekAvailable: boolean
  onSave: (patch: TaskPatch) => void
  onToggleDone: () => void
  onDelete: () => void
  onClose: () => void
}>) {
  const [draft, setDraft] = useState<Draft>({
    title: task.title,
    planDate: task.planDate,
    startTime: task.startTime,
    durationMin: task.durationMin,
    dueDate: task.dueDate,
    area: task.area && task.area !== 'otra' ? task.area : null,
  })
  const set = (changes: Partial<Draft>) => setDraft((d) => ({ ...d, ...changes }))
  const monday = startOfWeek(today)
  const days = WEEK_LETTERS.map((letter, i) => ({ letter, date: addDays(monday, i) }))
  const friday = addDays(monday, 4)
  const dueChoices = [
    { label: 'Hoy', date: today },
    { label: 'Mañana', date: addDays(today, 1) },
    ...(friday > addDays(today, 1) ? [{ label: 'Viernes', date: friday }] : []),
  ]
  const customDue = draft.dueDate !== null && !dueChoices.some((c) => c.date === draft.dueDate)
  const customDuration = draft.durationMin !== null && !DURATIONS.includes(draft.durationMin)
  const patch = diff(task, draft, monday)
  const { guard, prompt } = useDiscardGuard(Object.keys(patch).length > 0 || !draft.title.trim())
  const isDone = task.status === 'done'
  const navigate = useNavigate()
  const spent = spentLabel(task.spentSeconds, task.durationMin)

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!draft.title.trim()) return
    if (Object.keys(patch).length === 0) onClose()
    else onSave(patch)
  }

  return (
    <Sheet onClose={onClose} label="Tarea" as="form" onSubmit={submit} guard={guard}>
      {(close, forceClose) => (
        <>
          <div className="row row--between">
            <h2 style={{ fontSize: 'var(--fs-lg)' }}>Tarea</h2>
            <button type="button" className="iconbtn iconbtn--sm" onClick={close} aria-label="Cerrar">
              <IconClose />
            </button>
          </div>

          <label className="field">
            <span className="field__label">Qué hay que hacer</span>
            <input
              className="input"
              value={draft.title}
              maxLength={300}
              onChange={(e) => set({ title: e.target.value })}
              aria-invalid={!draft.title.trim()}
            />
          </label>

          {weekAvailable && (
            <>
              <fieldset className="field tsheet__group">
                <legend className="field__label">Cuándo</legend>
                <div className="tsheet__chips">
                  <Choice on={draft.planDate === null} label="Esta semana" onClick={() => set({ planDate: null })} />
                  {days.map((d) => (
                    <Choice
                      key={d.date}
                      on={draft.planDate === d.date}
                      label={d.date === today ? 'Hoy' : d.letter}
                      ariaLabel={d.date === today ? 'Hoy' : WEEKDAY.format(parseISO(d.date))}
                      disabled={d.date < today && draft.planDate !== d.date}
                      onClick={() => set({ planDate: d.date })}
                    />
                  ))}
                </div>
                {draft.planDate !== null && draft.planDate < monday && (
                  <span className="field__hint">Está en el {WEEKDAY.format(parseISO(draft.planDate))} de otra semana.</span>
                )}
              </fieldset>

              {draft.planDate !== null && (
                <label className="field">
                  <span className="field__label">Hora (opcional)</span>
                  <span className="tsheet__time">
                    <input
                      type="time"
                      className="input"
                      value={draft.startTime ?? ''}
                      onChange={(e) => set({ startTime: e.target.value || null })}
                    />
                    {draft.startTime && (
                      <button type="button" className="btn--link" onClick={() => set({ startTime: null })}>
                        Quitar
                      </button>
                    )}
                  </span>
                </label>
              )}

              <fieldset className="field tsheet__group">
                <legend className="field__label">Tiempo estimado</legend>
                <div className="tsheet__chips">
                  <Choice on={draft.durationMin === null} label="Sin tiempo" onClick={() => set({ durationMin: null })} />
                  {DURATIONS.map((m) => (
                    <Choice key={m} on={draft.durationMin === m} label={formatDuration(m)} onClick={() => set({ durationMin: m })} />
                  ))}
                  {customDuration && <Choice on label={formatDuration(draft.durationMin!)} onClick={() => {}} />}
                </div>
                {spent && <p className="tsheet__spent">{spent}</p>}
              </fieldset>

              <fieldset className="field tsheet__group">
                <legend className="field__label">Plazo</legend>
                <div className="tsheet__chips">
                  <Choice on={draft.dueDate === null} label="Sin plazo" onClick={() => set({ dueDate: null })} />
                  {dueChoices.map((c) => (
                    <Choice key={c.label} on={draft.dueDate === c.date} label={c.label} onClick={() => set({ dueDate: c.date })} />
                  ))}
                  <label className={`chip tsheet__chip tsheet__date${customDue ? ' chip--selected' : ''}`}>
                    <span>{customDue ? draft.dueDate!.split('-').reverse().slice(0, 2).join('/') : 'Otra fecha'}</span>
                    <input
                      type="date"
                      aria-label="Otra fecha de plazo"
                      value={draft.dueDate ?? ''}
                      onChange={(e) => set({ dueDate: e.target.value || null })}
                    />
                  </label>
                </div>
              </fieldset>
            </>
          )}

          <AreaColorPicker title={draft.title} value={draft.area} onChange={(area) => set({ area })} />

          {prompt(forceClose)}
          <button type="submit" className="btn btn--primary btn--block" disabled={!draft.title.trim()}>
            Guardar
          </button>
          <div className="tsheet__actions">
            <button type="button" className="btn btn--secondary" onClick={onToggleDone}>
              {isDone ? 'Desmarcar' : 'Marcar como hecha'}
            </button>
            {weekAvailable && !isDone && (
              <button type="button" className="btn btn--secondary" onClick={() => navigate(`/tarea/${task.id}/enfoque`)}>
                <IconTimer size={16} /> Enfocarme
              </button>
            )}
            <button type="button" className="btn--danger-link" onClick={onDelete}>
              Eliminar
            </button>
          </div>
        </>
      )}
    </Sheet>
  )
}
