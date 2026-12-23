import { describe, expect, it } from 'vitest'
import {
  canSkip,
  goalWeekdays,
  monthDots,
  rowTone,
  weekDaySummary,
  type DayAgendaSession,
  type DayHabitRowItem,
} from '@/screens/calendar/agendaItems'
import type { CalendarEvent, Goal, Habit, ScheduleBlock, Task } from '@/lib/types'

function goal(over: Partial<Goal> = {}): Goal {
  return {
    id: 'g1', userId: 'u1', title: 'Aprender inglés', why: null, targetDate: null, area: 'aprendizaje',
    successCriteria: null, templateKey: 'x', lastReviewedAt: null, status: 'active',
    createdAt: '2026-06-01T00:00:00Z', completedAt: null, color: null, coverPath: null, coverOnCard: false, ...over,
  }
}
function session(over: Partial<DayAgendaSession> = {}): DayAgendaSession {
  return {
    key: 's1', goal: goal(), time: '08:00', span: { start: '08:00', end: '08:45' }, state: 'pending',
    targetLabel: '45 min', session: null, block: null, ...over,
  }
}
function habitRow(over: Partial<DayHabitRowItem> = {}): DayHabitRowItem {
  const habit: Habit = {
    id: 'h1', userId: 'u1', title: 'Tomar agua', area: 'salud', weekdays: [], times: null,
    icon: null, color: null, unit: null, timesPerDay: 1, pausedUntil: null,
    goalId: null, createdAt: '2026-06-01T00:00:00Z', archivedAt: null,
  }
  return { key: 'h-h1', habit, doneCount: 0, target: 1, complete: false, time: null, ...over }
}
function ev(over: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'e1', userId: 'u1', goalId: null, title: 'Dentista', notes: null, date: '2026-06-09',
    startTime: null, endTime: null, allDay: false, doneAt: null, createdAt: '2026-06-01T00:00:00Z', ...over,
  }
}
const base = { day: '2026-06-09', today: '2026-06-09', sessions: [], habits: [], events: [], deadlines: [] }

describe('weekDaySummary', () => {
  it('día vacío', () => {
    expect(weekDaySummary(base)).toEqual({ main: 'Nada agendado', sub: null, dots: [] })
  })
  it('hoy: "X de N sesiones" y el resto en la línea secundaria, con un punto por meta', () => {
    const s = weekDaySummary({
      ...base,
      sessions: [session({ state: 'done' }), session({ key: 's2', goal: goal({ id: 'g2', area: 'salud' }) })],
      habits: [habitRow({ complete: true }), habitRow({ key: 'h-h2' })],
      events: [ev()],
      deadlines: [goal({ id: 'g9', title: 'Ahorrar para el viaje' })],
    })
    expect(s.main).toBe('1 de 2 sesiones')
    expect(s.sub).toBe('Hábitos 1 de 2 · 1 evento · Meta: Ahorrar para el viaje')
    expect(s.dots).toEqual(['aprendizaje', 'salud'])
  })
  it('día pasado con todo cumplido: "N sesiones cumplidas"', () => {
    const s = weekDaySummary({ ...base, day: '2026-06-08', sessions: [session({ state: 'done' })] })
    expect(s.main).toBe('1 sesión cumplida')
  })
  it('cuenta las tareas del día: hechas de total hoy, solo el total en el futuro', () => {
    const t = (status: 'done' | 'pending') => ({ id: status, status }) as Task
    expect(weekDaySummary({ ...base, tasks: [t('done'), t('pending')] }).main).toBe('Tareas 1 de 2')
    expect(weekDaySummary({ ...base, day: '2099-01-01', tasks: [t('pending')] }).main).toBe('1 tarea')
  })
  it('día pasado con una done y una partial: la parcial también cuenta como cumplida', () => {
    const s = weekDaySummary({
      ...base,
      day: '2026-06-08',
      sessions: [session({ state: 'done' }), session({ key: 's2', state: 'partial' })],
    })
    expect(s.main).toBe('2 sesiones cumplidas')
  })
  it('día pasado con una done y una pending: "X de N" (no todas cumplidas)', () => {
    const s = weekDaySummary({
      ...base,
      day: '2026-06-08',
      sessions: [session({ state: 'done' }), session({ key: 's2', state: 'pending' })],
    })
    expect(s.main).toBe('1 de 2 sesiones')
  })
  it('día pasado con dos done: "2 sesiones cumplidas"', () => {
    const s = weekDaySummary({
      ...base,
      day: '2026-06-08',
      sessions: [session({ state: 'done' }), session({ key: 's2', state: 'done' })],
    })
    expect(s.main).toBe('2 sesiones cumplidas')
  })
  it('día futuro: "N sesiones" y "N hábitos"', () => {
    const s = weekDaySummary({ ...base, day: '2026-06-10', sessions: [session()], habits: [habitRow()] })
    expect(s.main).toBe('1 sesión')
    expect(s.sub).toBe('1 hábito')
  })
  it('sin sesiones, lo primero que exista es la línea principal', () => {
    const s = weekDaySummary({ ...base, events: [ev(), ev({ id: 'e2' })] })
    expect(s.main).toBe('2 eventos')
    expect(s.sub).toBeNull()
  })
  it('varias metas con fecha se cuentan', () => {
    const s = weekDaySummary({ ...base, deadlines: [goal({ id: 'a' }), goal({ id: 'b' })] })
    expect(s.main).toBe('2 metas con fecha')
  })
})

describe('canSkip', () => {
  const today = '2026-10-28'
  it('solo se salta lo pendiente o proyectado', () => {
    expect(canSkip('pending', today, today)).toBe(true)
    expect(canSkip('projected', '2026-10-29', today)).toBe(true)
    for (const st of ['running', 'done', 'partial', 'missed', 'unconfirmed', 'skipped'] as const) {
      expect(canSkip(st, today, today)).toBe(false)
    }
  })
  it('un día pasado no se salta (no repara una racha rota)', () => {
    expect(canSkip('pending', '2026-10-27', today)).toBe(false)
  })
})

describe('goalWeekdays', () => {
  function block(id: string, weekday: number): ScheduleBlock {
    return {
      id, goalId: 'g1', userId: 'u1', weekday, targetKind: 'time', targetValue: 30, unit: null,
      startTime: null, createdAt: '2026-06-01T00:00:00Z',
    }
  }
  it('días únicos y ordenados aunque haya varios momentos el mismo día', () => {
    expect(goalWeekdays([block('a', 4), block('b', 0), block('c', 0), block('d', 2)])).toEqual([0, 2, 4])
  })
  it('sin bloques, sin días', () => {
    expect(goalWeekdays([])).toEqual([])
  })
})

describe('monthDots', () => {
  it('pone la fecha objetivo primero (con su área) y nunca más de 3 puntos', () => {
    const dots = monthDots({ sessions: 5, deadline: 'aprendizaje' })
    expect(dots.map((d) => [d.kind, d.area])).toEqual([
      ['goal', 'aprendizaje'],
      ['session', null],
      ['session', null],
    ])
  })

  it('un punto neutro por sesión; sin sesiones ni fecha, ninguno', () => {
    expect(monthDots({ sessions: 2, deadline: null }).map((d) => d.kind)).toEqual(['session', 'session'])
    expect(monthDots({ sessions: 0, deadline: null })).toEqual([])
  })
})

describe('rowTone of loose events', () => {
  const row = (event: CalendarEvent) => ({ kind: 'event' as const, key: event.id, start: null, end: null, event, goal: null })

  it('uses the area saved with the event', () => {
    expect(rowTone(row(ev({ area: 'salud' })))).toBe('salud')
  })

  it('never paints a loose event grey, even without area', () => {
    for (const title of ['Organizar un poco la casa', 'Revisar la moto', 'Planear mi día de trabajo mañana']) {
      expect(rowTone(row(ev({ title })))).not.toBe('otra')
    }
  })

  it('the goal color wins over the event area', () => {
    expect(rowTone({ ...row(ev({ area: 'salud' })), goal: goal() })).toBe('aprendizaje')
  })
})

