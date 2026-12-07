import { formatDuration } from '@/domain/timeFormat'

/**
 * Enfoque opcional de una tarea (pomodoro). El tiempo real vive en dos campos:
 * `spentSeconds` (lo ya cerrado) y `focusStartedAt` (el intervalo abierto).
 * Funciones puras; la persistencia está en services/taskFocus.ts.
 */

export const FOCUS_CHOICES = [15, 25, 45, 50] as const
export const BREAK_CHOICES = [5, 10, 15] as const
export const DEFAULT_FOCUS_MIN = 25
export const DEFAULT_BREAK_MIN = 5
export const FOCUS_RANGE = { min: 5, max: 120 } as const
export const BREAK_RANGE = { min: 1, max: 60 } as const

/** Un intervalo abierto más largo que esto es un cronómetro olvidado. */
export const STALE_FOCUS_SECONDS = 4 * 60 * 60

export interface FocusClock {
  spentSeconds: number
  focusStartedAt: string | null
}

/** Segundos del intervalo abierto; 0 si no corre. */
export function openSeconds(clock: FocusClock, now: Date): number {
  if (!clock.focusStartedAt) return 0
  return Math.max(0, Math.floor((now.getTime() - new Date(clock.focusStartedAt).getTime()) / 1000))
}

export function isStale(clock: FocusClock, now: Date): boolean {
  return openSeconds(clock, now) > STALE_FOCUS_SECONDS
}

/** Total acumulado al cerrar el intervalo abierto; uno olvidado cuenta como un solo ciclo. */
export function closedSpent(clock: FocusClock, now: Date, focusMinutes: number): number {
  const open = openSeconds(clock, now)
  return clock.spentSeconds + (open > STALE_FOCUS_SECONDS ? focusMinutes * 60 : open)
}

/** Lo que queda del ciclo, contando lo que ya corrió antes de una pausa (`doneInCycle`). */
export function cycleRemaining(clock: FocusClock, now: Date, focusMinutes: number, doneInCycle = 0): number {
  return Math.max(0, focusMinutes * 60 - doneInCycle - openSeconds(clock, now))
}

export function clampMinutes(value: number, range: { min: number; max: number }): number {
  if (!Number.isFinite(value)) return range.min
  return Math.min(range.max, Math.max(range.min, Math.round(value)))
}

/** "Llevas 40 min de 1 h"; null si no hay estimado o aún no hay tiempo. */
export function spentLabel(spentSeconds: number, durationMin: number | null): string | null {
  if (!durationMin || spentSeconds <= 0) return null
  const minutes = Math.floor(spentSeconds / 60)
  const spent = minutes < 1 ? 'menos de 1 min' : formatDuration(minutes)
  return `Llevas ${spent} de ${formatDuration(durationMin)}`
}

/** "12:05" para el anillo. */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
