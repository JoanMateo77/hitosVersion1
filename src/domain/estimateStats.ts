import type { NicheId, Task } from '@/lib/types'
import { addDays, startOfWeek, todayISO } from '@/lib/date'
import { looseArea } from '@/domain/looseArea'
import { taskWeek } from '@/domain/weekTasks'

/**
 * "Tiempo en tareas" de Progreso. La comparación de tiempo usa solo tareas
 * hechas con estimado y con tiempo de enfoque; tachar sin enfoque cuenta para
 * "hechas" y "dentro del plazo", nunca para la estimación.
 */

export const STATS_WEEKS = 8
/** Con menos tareas comparables, una tendencia sería ruido. */
export const MIN_FOR_TREND = 5

export interface WeekEstimate {
  weekStart: string
  estimatedMin: number
  actualMin: number
  count: number
}

export interface EstimateTrend {
  count: number
  /** real / estimado: 1.2 = un 20 % más de lo estimado. */
  ratio: number
  sentence: string
}

export interface AreaTime {
  area: NicheId
  actualMin: number
}

export interface WeekTally {
  done: number
  total: number
  dueKept: number
  dueTotal: number
}

export interface EstimateStats {
  weeks: WeekEstimate[]
  trend: EstimateTrend | null
  /** Cuántas tareas comparables faltan para mostrar la tendencia. */
  missingForTrend: number
  byArea: AreaTime[]
  thisWeek: WeekTally
}

const isUser = (t: Task) => t.source === 'user'
const doneDate = (t: Task) => (t.doneAt ? todayISO(new Date(t.doneAt)) : null)
const comparable = (t: Task) => t.status === 'done' && t.durationMin !== null && t.spentSeconds > 0

function trendSentence(ratio: number): string {
  const pct = Math.round(Math.abs(ratio - 1) * 100)
  if (pct < 10) return 'Sueles estimar bien: tus tareas toman más o menos lo que calculas.'
  return ratio > 1
    ? `Tus tareas suelen tomar un ${pct} % más de lo que estimas.`
    : `Tus tareas suelen tomar un ${pct} % menos de lo que estimas.`
}

export function estimateTrend(tasks: Task[]): EstimateTrend | null {
  const pool = tasks.filter((t) => isUser(t) && comparable(t))
  if (pool.length < MIN_FOR_TREND) return null
  const estimated = pool.reduce((s, t) => s + (t.durationMin ?? 0), 0)
  const actual = pool.reduce((s, t) => s + t.spentSeconds / 60, 0)
  const ratio = actual / estimated
  return { count: pool.length, ratio, sentence: trendSentence(ratio) }
}

/** Aviso al capturar: solo si la persona suele quedarse corta de forma clara. */
export function captureHint(trend: EstimateTrend | null): string | null {
  return trend && trend.ratio >= 1.15 ? 'Sueles tardar un poco más de lo que estimas.' : null
}

export function estimateStats(tasks: Task[], today: string): EstimateStats {
  const monday = startOfWeek(today)
  const first = addDays(monday, -7 * (STATS_WEEKS - 1))
  const own = tasks.filter(isUser)

  const weeks: WeekEstimate[] = Array.from({ length: STATS_WEEKS }, (_, i) => ({
    weekStart: addDays(first, i * 7),
    estimatedMin: 0,
    actualMin: 0,
    count: 0,
  }))
  const byWeek = new Map(weeks.map((w) => [w.weekStart, w]))
  const areaMin = new Map<NicheId, number>()

  for (const t of own) {
    const date = doneDate(t)
    if (t.status !== 'done' || !date || date < first) continue
    if (t.spentSeconds > 0) {
      const area = looseArea(t.title, t.area)
      areaMin.set(area, (areaMin.get(area) ?? 0) + t.spentSeconds / 60)
    }
    const week = byWeek.get(startOfWeek(date))
    if (week && comparable(t)) {
      week.estimatedMin += t.durationMin ?? 0
      week.actualMin += t.spentSeconds / 60
      week.count += 1
    }
  }

  const recent = own.filter((t) => (doneDate(t) ?? '') >= first)
  const trend = estimateTrend(recent)
  const comparableCount = recent.filter(comparable).length

  const current = own.filter((t) => t.status !== 'postponed' && taskWeek(t) === monday)
  // Solo cuentan los plazos ya resueltos: una tarea pendiente con plazo futuro aún puede cumplirse.
  const withDue = current.filter((t) => t.dueDate !== null && (t.status === 'done' || t.dueDate < today))
  const thisWeek: WeekTally = {
    done: current.filter((t) => t.status === 'done').length,
    total: current.length,
    dueTotal: withDue.length,
    dueKept: withDue.filter((t) => t.status === 'done' && (doneDate(t) ?? '9999') <= (t.dueDate ?? '')).length,
  }

  return {
    weeks: weeks.map((w) => ({ ...w, actualMin: Math.round(w.actualMin) })),
    trend,
    missingForTrend: Math.max(0, MIN_FOR_TREND - comparableCount),
    byArea: [...areaMin]
      .map(([area, min]) => ({ area, actualMin: Math.round(min) }))
      .filter((a) => a.actualMin > 0)
      .sort((a, b) => b.actualMin - a.actualMin),
    thisWeek,
  }
}
