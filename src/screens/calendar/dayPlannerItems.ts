/**
 * Lo que ya hay en un día de la agenda, convertido en ítems del borrador
 * (dayPlan.ts). Las mismas fuentes que la hoja "Reorganizar el día".
 */
import { rangeMinutes } from '@/domain/commitment'
import type { CalendarEvent, Habit, Task } from '@/lib/types'
import type { WeekTaskContext } from '@/domain/dayPlanAi'
import { DAY_AREAS, DAY_DEFAULTS, type DayArea, type DayContextHabit, type DayItem } from '@/domain/dayPlan'
import type { DayAgendaSession } from '@/screens/calendar/agendaItems'

/** Duración supuesta de una repetición de hábito (suelen ser cortas). */
const HABIT_MINUTES = 15

export interface DayPlannerHabitRow {
  habit: Habit
  /** El hábito con las horas efectivas de ese día (excepción incluida). */
  effective: Habit
  hasOverride: boolean
}

const base = { window: null, mode: 'focus', together: null, untimed: false } as const

function sessionMinutes(s: DayAgendaSession): number {
  const target = s.session ?? s.block
  return target?.targetKind === 'time' ? target.targetValue : DAY_DEFAULTS.durationMin
}

export function buildDayPlannerContext(input: {
  sessions: DayAgendaSession[]
  habitRows: DayPlannerHabitRow[]
  events: CalendarEvent[]
  /** Tareas pendientes de ese día (con o sin hora). */
  tasks?: Task[]
}): { items: DayItem[]; habits: DayContextHabit[] } {
  const items: DayItem[] = []
  for (const s of input.sessions) {
    items.push({
      ...base,
      ref: `session:${s.key}`,
      source: 'session',
      title: s.goal.title,
      fixed: false,
      start: s.time,
      originalStart: s.time,
      durationMin: sessionMinutes(s),
      goalId: s.goal.id,
    })
  }
  for (const e of input.events) {
    if (e.allDay || !e.startTime) continue
    items.push({
      ...base,
      ref: `event:${e.id}`,
      source: 'event',
      title: e.title,
      fixed: true,
      start: e.startTime,
      originalStart: e.startTime,
      originalEnd: e.endTime,
      durationMin: (e.endTime && rangeMinutes(e.startTime, e.endTime)) || DAY_DEFAULTS.durationMin,
      goalId: e.goalId ?? null,
    })
  }
  for (const t of input.tasks ?? []) {
    if (t.status !== 'pending' || t.source !== 'user') continue
    items.push({
      ...base,
      ref: `task:${t.id}`,
      source: 'task',
      title: t.title,
      fixed: false,
      start: t.startTime,
      originalStart: t.startTime,
      durationMin: t.durationMin ?? DAY_DEFAULTS.durationMin,
      goalId: null,
      due: t.dueDate,
    })
  }
  const habits: DayContextHabit[] = []
  for (const r of input.habitRows) {
    const times = r.effective.times ?? []
    if (times.length === 0) continue
    habits.push({ habitId: r.habit.id, times: [...times], hasOverride: r.hasOverride })
    times.forEach((t, i) =>
      items.push({
        ...base,
        ref: `habit:${r.habit.id}:${i}`,
        source: 'habit',
        title: r.habit.title,
        fixed: false,
        start: t,
        originalStart: t,
        durationMin: HABIT_MINUTES,
        goalId: null,
      }),
    )
  }
  return { items, habits }
}

const dayArea = (area: string | null | undefined): DayArea | null => (DAY_AREAS.includes(area as DayArea) ? (area as DayArea) : null)

/** Tareas de la semana sin día, en la forma que viaja a la IA. */
export function weekTasksForAi(tasks: Task[]): WeekTaskContext[] {
  return tasks.map((t) => ({ id: t.id, title: t.title, durationMin: t.durationMin, area: dayArea(t.area), due: t.dueDate }))
}
