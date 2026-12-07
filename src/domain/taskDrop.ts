import type { Task } from '@/lib/types'
import { minutesToTime, timeToMinutes } from '@/domain/clock'

/**
 * Destinos del arrastre de tareas (`data-drop`):
 * - `today` / `week`: la lista de hoy o la semana sin día (Hoy y bandeja).
 * - `day:<fecha>`: un día de la semana, sin hora.
 * - `untimed:<fecha>`: "Sin hora" de un día.
 * - `at:<fecha>:<HH:MM>`: una hora de un día (redondeada a 15 min).
 */
export function dropTarget(day: string, kind: 'day' | 'untimed'): string
export function dropTarget(day: string, kind: 'at', time: string): string
export function dropTarget(day: string, kind: 'day' | 'untimed' | 'at', time?: string): string {
  return kind === 'at' ? `at:${day}:${time}` : `${kind}:${day}`
}

/** Lo que un arrastre cambia de una tarea: día, hora y semana. */
export interface TaskMove {
  planDate: string | null
  startTime?: string | null
  weekStart?: string | null
}

const QUARTER = 15

function roundToQuarter(hhmm: string): string {
  const min = Math.round(timeToMinutes(hhmm) / QUARTER) * QUARTER
  return minutesToTime(Math.min(min, 24 * 60 - QUARTER))
}

/** Lo que cambia en la tarea al soltarla en `target`; null si no cambia nada o el destino no se entiende. */
export function dropPatch(task: Task, target: string, today: string, weekStart: string): TaskMove | null {
  const [kind, day, time] = target.split(/:(?=\d{4}-|\d{2}:)/)
  let patch: TaskMove
  if (kind === 'today') patch = { planDate: today }
  else if (kind === 'week') patch = { planDate: null, weekStart: task.weekStart ?? weekStart }
  else if ((kind === 'day' || kind === 'untimed') && day) patch = { planDate: day, startTime: kind === 'untimed' ? null : task.startTime }
  else if (kind === 'at' && day && time) patch = { planDate: day, startTime: roundToQuarter(time) }
  else return null
  const same =
    patch.planDate === task.planDate &&
    (patch.startTime === undefined || patch.startTime === task.startTime) &&
    (patch.planDate !== null || task.weekStart === patch.weekStart)
  return same ? null : patch
}

/** Los valores previos de lo que cambia, para "Deshacer". */
export function undoPatch(task: Task, patch: TaskMove): TaskMove {
  const undo: TaskMove = { planDate: task.planDate, startTime: task.startTime }
  if (patch.planDate === null || task.planDate === null) undo.weekStart = task.weekStart
  return undo
}
