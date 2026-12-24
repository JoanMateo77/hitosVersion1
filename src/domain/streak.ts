import { addDays } from '@/lib/date'

/** Un día para una racha: suma, la corta, o no cuenta (libre, saltado, en pausa). */
export type DayMark = 'done' | 'missed' | 'neutral'

/** Recibe los días del más reciente al más antiguo, cada uno una sola vez. */
export type MarkOf = (dateISO: string) => DayMark

const MAX_DAYS = 365

/** Días seguidos hasta hoy. Hoy sin cumplir no la corta: todavía se puede. */
export function currentStreak(today: string, markOf: MarkOf): number {
  let streak = markOf(today) === 'done' ? 1 : 0
  const past = MAX_DAYS - streak
  for (let i = 1; i <= past; i++) {
    const mark = markOf(addDays(today, -i))
    if (mark === 'done') streak++
    else if (mark === 'missed') break
  }
  return streak
}

/** El tramo más largo dentro de [fromISO, toISO]. */
export function bestStreak(fromISO: string, toISO: string, markOf: MarkOf): number {
  let best = 0
  let run = 0
  for (let date = toISO; date >= fromISO; date = addDays(date, -1)) {
    const mark = markOf(date)
    if (mark === 'done') best = Math.max(best, ++run)
    else if (mark === 'missed') run = 0
  }
  return best
}
