import type { Task } from '@/lib/types'
import { addDays, daysUntil, parseISO, startOfWeek } from '@/lib/date'
import { formatDuration, formatTime12 } from '@/domain/timeFormat'
import { freeIntervals } from '@/domain/clock'

/**
 * Tareas de la semana: lo que hay que hacer esta semana sin decidir el día.
 * Funciones puras; la persistencia vive en services/tasks.ts.
 */

const isOpen = (t: Task) => t.source === 'user' && t.status === 'pending'

/** Lunes de la semana de la tarea: la de su día si lo tiene; si no, la anotada. */
export function taskWeek(task: Task): string | null {
  return task.planDate ? startOfWeek(task.planDate) : task.weekStart
}

export function unscheduled(tasks: Task[], weekStart: string): Task[] {
  return tasks.filter((t) => isOpen(t) && !t.planDate && t.weekStart === weekStart)
}

export function fitsGap(task: Task, gapMin: number): boolean {
  return task.durationMin === null || task.durationMin <= gapMin
}

export interface DayLoad {
  estimatedMin: number
  withoutEstimate: number
  freeMin: number
  over: boolean
}

/** Lo estimado de las pendientes del día frente a los minutos libres; null si nada tiene duración. */
export function dayLoad(tasks: Task[], freeMin: number): DayLoad | null {
  const open = tasks.filter(isOpen)
  const timed = open.filter((t) => t.durationMin !== null)
  if (timed.length === 0) return null
  const estimatedMin = timed.reduce((sum, t) => sum + (t.durationMin ?? 0), 0)
  return { estimatedMin, withoutEstimate: open.length - timed.length, freeMin, over: estimatedMin > freeMin }
}

export interface WeekLoad {
  count: number
  estimatedMin: number
  withoutEstimate: number
}

export function weekLoad(tasks: Task[], weekStart: string): WeekLoad {
  const open = unscheduled(tasks, weekStart)
  return {
    count: open.length,
    estimatedMin: open.reduce((sum, t) => sum + (t.durationMin ?? 0), 0),
    withoutEstimate: open.filter((t) => t.durationMin === null).length,
  }
}

export type DueState = 'none' | 'ok' | 'today' | 'overdue' | 'plannedLate'

export function dueState(task: Task, today: string): DueState {
  if (!task.dueDate || task.status !== 'pending') return 'none'
  if (task.dueDate < today) return 'overdue'
  if (task.dueDate === today) return 'today'
  if (task.planDate && task.planDate > task.dueDate) return 'plannedLate'
  return 'ok'
}

const WEEKDAY = new Intl.DateTimeFormat('es', { weekday: 'long' })
const DAY_MONTH = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' })

/** "20 dic": Intl devuelve "20 dic." en algunos motores; el punto sobra en una fila. */
function shortDate(dateISO: string): string {
  return DAY_MONTH.format(parseISO(dateISO)).replace('.', '')
}

/** "Vence el viernes", "Vence hoy", "Venció ayer"; null si no hay plazo. */
export function dueLabel(task: Task, today: string): string | null {
  if (!task.dueDate) return null
  const days = daysUntil(task.dueDate, today)
  if (days === 0) return 'Vence hoy'
  if (days === 1) return 'Vence mañana'
  if (days === -1) return 'Venció ayer'
  if (days < 0) return `Venció el ${shortDate(task.dueDate)}`
  if (days < 7) return `Vence el ${WEEKDAY.format(parseISO(task.dueDate))}`
  return `Vence el ${shortDate(task.dueDate)}`
}

/** Una tarea sin día cuyo plazo llegó no puede quedarse escondida en la lista de la semana. */
export function surfacesToday(task: Task, today: string): boolean {
  return isOpen(task) && !task.planDate && task.dueDate !== null && task.dueDate <= today
}

/** Primero lo que vence antes; a igual plazo, en el orden en que se anotaron. */
export function sortForWeek(tasks: Task[]): Task[] {
  return tasks
    .map((task, index) => ({ task, index }))
    .sort((a, b) => {
      const da = a.task.dueDate ?? '9999-12-31'
      const db = b.task.dueDate ?? '9999-12-31'
      if (da !== db) return da < db ? -1 : 1
      return a.task.createdAt.localeCompare(b.task.createdAt) || a.index - b.index
    })
    .map(({ task }) => task)
}

export function lastWeekLeftovers(tasks: Task[], weekStart: string): Task[] {
  const previous = addDays(weekStart, -7)
  return tasks.filter((t) => isOpen(t) && taskWeek(t) === previous)
}

export function earlierThisWeek(tasks: Task[], today: string): Task[] {
  const monday = startOfWeek(today)
  return tasks.filter((t) => isOpen(t) && t.planDate !== null && t.planDate >= monday && t.planDate < today)
}

export function taskMeta(task: Task, today: string): string {
  const parts = [
    task.startTime ? formatTime12(task.startTime) : null,
    task.durationMin === null ? null : formatDuration(task.durationMin),
    dueLabel(task, today),
  ].filter((p): p is string => p !== null)
  if (parts.length === 0) return task.planDate ? 'Sin hora' : ''
  return parts.join(' · ')
}

/** Hasta `limit` tareas sin día de la semana que caben en un hueco: primero las que tienen tiempo, más largas antes. */
export function gapSuggestions(tasks: Task[], weekStart: string, gapMin: number, limit = 5): Task[] {
  const fitting = sortForWeek(unscheduled(tasks, weekStart).filter((t) => fitsGap(t, gapMin)))
  const timed = fitting.filter((t) => t.durationMin !== null).sort((a, b) => (b.durationMin ?? 0) - (a.durationMin ?? 0))
  return [...timed, ...fitting.filter((t) => t.durationMin === null)].slice(0, limit)
}

/** Minutos libres que quedan en el día: entre ahora (o el inicio) y el fin, sin lo ocupado. */
export function freeMinutesLeft(
  busy: Array<{ startMin: number; endMin: number }>,
  nowMin: number,
  dayStartMin = 6 * 60,
  dayEndMin = 22 * 60,
): number {
  const from = Math.max(nowMin, dayStartMin)
  if (from >= dayEndMin) return 0
  return freeIntervals(busy, from, dayEndMin).reduce((sum, i) => sum + i.endMin - i.startMin, 0)
}

/** "Tus tareas suman 4 h; te quedan 3 h libres." Un dato, sin juicio. */
export function capacityLabel(load: DayLoad): string {
  const free = load.freeMin > 0 ? `te quedan ${formatDuration(load.freeMin)} libres` : 'no te queda tiempo libre hoy'
  const unknown =
    load.withoutEstimate === 0 ? '' : ` (${load.withoutEstimate === 1 ? '1 sin tiempo' : `${load.withoutEstimate} sin tiempo`})`
  return `Tus tareas suman ${formatDuration(load.estimatedMin)}${unknown}; ${free}.`
}
