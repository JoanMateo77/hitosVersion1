import { describe, expect, it } from 'vitest'
import {
  ACCOMPLISHMENT_MAX,
  activeBlocksOf,
  appendAccomplishment,
  activeCommittedWeekdays,
  bestStreakCommitted,
  currentStreakCommitted,
  dayState,
  doneDatesOf,
  elapsedSeconds,
  globalStreak,
  isStaleRunning,
  isTimeReached,
  milestoneProgress,
  neutralDatesOf,
  nextMilestoneTitle,
  pickSuggestion,
  remainingSeconds,
  sessionForNote,
  weekConsistency,
} from '@/domain/sessions'
import type { Milestone, ScheduleBlock, Session } from '@/lib/types'
import { getTemplate } from '@/domain/templates'

function session(over: Partial<Session> = {}): Session {
  return {
    id: 's1',
    goalId: 'g1',
    userId: 'u1',
    scheduleId: 'b1',
    date: '2026-06-10',
    targetKind: 'time',
    targetValue: 25,
    unit: null,
    plannedTime: null,
    startedAt: null,
    endedAt: null,
    actualValue: null,
    status: 'pending',
    pausedAt: null,
    pausedTotalSeconds: 0,
    accomplishment: null,
    createdAt: '2026-06-10T00:00:00Z',
    ...over,
  }
}

function block(weekday: number, over: Partial<ScheduleBlock> = {}): ScheduleBlock {
  return {
    id: `b-${weekday}-${over.startTime ?? 'x'}`,
    goalId: 'g1',
    userId: 'u1',
    weekday,
    targetKind: 'time',
    targetValue: 25,
    unit: null,
    startTime: null,
    createdAt: '2026-06-01T00:00:00Z',
    ...over,
  }
}

function milestone(done: boolean, position: number): Milestone {
  return {
    id: `m${position}`,
    goalId: 'g1',
    userId: 'u1',
    title: `Etapa ${position}`,
    position,
    targetDate: null,
    doneAt: done ? '2026-06-01T00:00:00Z' : null,
    createdAt: '2026-05-01T00:00:00Z',
  }
}

function ms(over: Partial<Milestone>): Milestone {
  return {
    id: 'm', goalId: 'g', userId: 'u', title: 'Etapa', position: 0, targetDate: null,
    doneAt: null, createdAt: '2026-06-01T00:00:00Z', ...over,
  }
}

describe('elapsedSeconds', () => {
  it('sin arrancar es 0', () => {
    expect(elapsedSeconds(session(), new Date('2026-06-10T10:30:00Z'))).toBe(0)
  })
  it('cuenta desde started_at descontando pausas acumuladas', () => {
    const s = session({ startedAt: '2026-06-10T10:00:00Z', pausedTotalSeconds: 300, status: 'running' })
    expect(elapsedSeconds(s, new Date('2026-06-10T10:30:00Z'))).toBe(1500)
  })
  it('en pausa, el reloj queda congelado en paused_at', () => {
    const s = session({
      startedAt: '2026-06-10T10:00:00Z',
      pausedAt: '2026-06-10T10:20:00Z',
      status: 'running',
    })
    // now muy posterior: no importa, está pausada
    expect(elapsedSeconds(s, new Date('2026-06-10T11:00:00Z'))).toBe(1200)
  })
  it('cerrada, cuenta hasta ended_at', () => {
    const s = session({
      startedAt: '2026-06-10T10:00:00Z',
      endedAt: '2026-06-10T10:10:00Z',
      status: 'done',
    })
    expect(elapsedSeconds(s, new Date('2026-06-10T12:00:00Z'))).toBe(600)
  })
  it('nunca negativo', () => {
    const s = session({ startedAt: '2026-06-10T10:00:00Z', pausedTotalSeconds: 9999, status: 'running' })
    expect(elapsedSeconds(s, new Date('2026-06-10T10:01:00Z'))).toBe(0)
  })
})

describe('remainingSeconds / isTimeReached', () => {
  const s = session({ startedAt: '2026-06-10T10:00:00Z', status: 'running' }) // 25 min
  it('restan target*60 - transcurrido, con piso en 0', () => {
    expect(remainingSeconds(s, new Date('2026-06-10T10:10:00Z'))).toBe(900)
    expect(remainingSeconds(s, new Date('2026-06-10T11:00:00Z'))).toBe(0)
  })
  it('isTimeReached al cumplir el objetivo', () => {
    expect(isTimeReached(s, new Date('2026-06-10T10:24:59Z'))).toBe(false)
    expect(isTimeReached(s, new Date('2026-06-10T10:25:00Z'))).toBe(true)
  })
  it('count nunca "alcanza por tiempo"', () => {
    const c = session({ targetKind: 'count', targetValue: 10, startedAt: '2026-06-10T10:00:00Z' })
    expect(isTimeReached(c, new Date('2026-06-11T10:00:00Z'))).toBe(false)
  })
})

describe('isStaleRunning', () => {
  it('corriendo con fecha anterior a hoy', () => {
    expect(isStaleRunning(session({ status: 'running', date: '2026-06-09' }), '2026-06-10')).toBe(true)
    expect(isStaleRunning(session({ status: 'running', date: '2026-06-10' }), '2026-06-10')).toBe(false)
    expect(isStaleRunning(session({ status: 'pending', date: '2026-06-09' }), '2026-06-10')).toBe(false)
  })
})

describe('pickSuggestion', () => {
  const template = getTemplate('salud_fisico')
  it('estable para mismo día y meta', () => {
    expect(pickSuggestion(template, 'g1', '2026-06-10')).toBe(pickSuggestion(template, 'g1', '2026-06-10'))
  })
  it('siempre sale del pool de la plantilla', () => {
    expect(template.actions).toContain(pickSuggestion(template, 'g1', '2026-06-10'))
  })
  it('rota entre días', () => {
    const days = ['2026-06-10', '2026-06-11', '2026-06-12', '2026-06-13']
    const picks = new Set(days.map((d) => pickSuggestion(template, 'g1', d)))
    expect(picks.size).toBeGreaterThan(1)
  })
})

describe('milestoneProgress', () => {
  it('cuenta cumplidos sobre total', () => {
    const ms = [milestone(true, 0), milestone(true, 1), milestone(false, 2), milestone(false, 3)]
    expect(milestoneProgress(ms)).toEqual({ done: 2, total: 4, ratio: 0.5 })
  })
  it('sin hitos: ratio 0', () => {
    expect(milestoneProgress([])).toEqual({ done: 0, total: 0, ratio: 0 })
  })
})

describe('weekConsistency', () => {
  // Semana del lunes 2026-06-08 al domingo 2026-06-14
  const blocks = [block(0), block(2), block(4)]
  it('cumplidas (done|partial) sobre comprometidas', () => {
    const sessions = [
      session({ date: '2026-06-08', status: 'done' }),
      session({ date: '2026-06-10', status: 'partial' }),
      session({ date: '2026-06-12', status: 'pending' }),
      session({ date: '2026-06-01', status: 'done' }), // fuera de la semana
    ]
    expect(weekConsistency(blocks, sessions, '2026-06-08')).toEqual({ done: 2, committed: 3 })
  })
  it('las espontáneas cumplidas también cuentan como hechas', () => {
    const sessions = [session({ date: '2026-06-09', status: 'done', scheduleId: null })]
    expect(weekConsistency(blocks, sessions, '2026-06-08')).toEqual({ done: 1, committed: 3 })
  })
})

describe('bestStreakCommitted', () => {
  const committed = new Set([0, 2, 4]) // Lu, Mi, Vi
  it('encuentra la mejor racha histórica saltando días no comprometidos', () => {
    // Semana 1 completa (Lu 1, Mi 3, Vi 5 jun), hueco, luego Vi 12 jun solo
    const done = new Set(['2026-06-01', '2026-06-03', '2026-06-05', '2026-06-12'])
    expect(bestStreakCommitted(done, committed, '2026-06-01', '2026-06-14')).toBe(3)
  })
  it('sin compromiso devuelve 0', () => {
    expect(bestStreakCommitted(new Set(['2026-06-01']), new Set(), '2026-06-01', '2026-06-14')).toBe(0)
  })
})

describe('currentStreakCommitted', () => {
  const committed = new Set([0, 2, 4]) // Lu, Mi, Vi
  it('cuenta días comprometidos cumplidos; el finde no comprometido no rompe', () => {
    // hoy sábado 13; Vi 12, Mi 10 y Lu 8 hechos
    const done = new Set(['2026-06-12', '2026-06-10', '2026-06-08'])
    expect(currentStreakCommitted(done, committed, '2026-06-13')).toBe(3)
  })
  it('se corta en un día comprometido sin sesión hecha', () => {
    const done = new Set(['2026-06-12', '2026-06-08']) // falta el miércoles 10
    expect(currentStreakCommitted(done, committed, '2026-06-13')).toBe(1)
  })
  it('hoy comprometido sin hacer todavía no rompe (queda en juego)', () => {
    // hoy viernes 12 sin hacer; Mi 10 y Lu 8 hechos
    const done = new Set(['2026-06-10', '2026-06-08'])
    expect(currentStreakCommitted(done, committed, '2026-06-12')).toBe(2)
  })
  it('hoy hecho y comprometido cuenta', () => {
    const done = new Set(['2026-06-12', '2026-06-10'])
    expect(currentStreakCommitted(done, committed, '2026-06-12')).toBe(2)
  })
  it('sin días comprometidos no hay racha', () => {
    expect(currentStreakCommitted(new Set(['2026-06-12']), new Set(), '2026-06-13')).toBe(0)
  })
})

describe('nextMilestoneTitle', () => {
  it('la primera etapa sin cumplir por posición, aunque llegue desordenada', () => {
    const list = [
      ms({ id: 'b', title: 'Segunda', position: 1 }),
      ms({ id: 'a', title: 'Primera', position: 0, doneAt: '2026-06-02T00:00:00Z' }),
      ms({ id: 'c', title: 'Tercera', position: 2 }),
    ]
    expect(nextMilestoneTitle(list)).toBe('Segunda')
  })
  it('null si no hay etapas o todas están cumplidas', () => {
    expect(nextMilestoneTitle([])).toBeNull()
    expect(nextMilestoneTitle([ms({ doneAt: '2026-06-02T00:00:00Z' })])).toBeNull()
  })
})

describe('globalStreak', () => {
  const goals = [
    { id: 'g1', status: 'active' as const },
    { id: 'g2', status: 'paused' as const },
  ]
  const blocks = [
    { id: 'b-mon', goalId: 'g1', weekday: 0 }, // lunes
    { id: 'b-wed', goalId: 'g2', weekday: 2 }, // miércoles, de una meta pausada
  ] as Pick<ScheduleBlock, 'id' | 'goalId' | 'weekday'>[]

  it('ignora los bloques de metas no activas', () => {
    expect([...activeCommittedWeekdays(goals, blocks)]).toEqual([0])
    expect(activeBlocksOf(goals, blocks).map((b) => b.id)).toEqual(['b-mon'])
  })

  it('solo cuenta sesiones done o partial', () => {
    const dates = doneDatesOf([
      { date: '2026-09-07', status: 'done' },
      { date: '2026-09-08', status: 'partial' },
      { date: '2026-09-09', status: 'missed' },
    ] as Session[])
    expect([...dates].sort()).toEqual(['2026-09-07', '2026-09-08'])
  })

  it('la racha no se rompe por un miércoles de una meta pausada', () => {
    // 2026-09-14 es lunes. Lunes 7 y lunes 14 cumplidos; miércoles 9 sin sesión.
    const sessions = [
      { date: '2026-09-07', status: 'done' },
      { date: '2026-09-14', status: 'done' },
    ] as Session[]
    expect(globalStreak(goals, blocks, sessions, '2026-09-14')).toBe(2)
  })
})

describe('dayState', () => {
  const today = '2026-09-14'
  const due = [{ id: 'b1' }]
  it('futuro comprometido es future, futuro libre es free', () => {
    expect(dayState('2026-09-15', today, [], due)).toBe('future')
    expect(dayState('2026-09-15', today, [], [])).toBe('free')
  })
  it('pasado sin compromiso ni sesiones es free', () => {
    expect(dayState('2026-09-10', today, [], [])).toBe('free')
  })
  it('done gana a partial', () => {
    expect(dayState('2026-09-10', today, [{ status: 'partial' }, { status: 'done' }] as Session[], due)).toBe('done')
    expect(dayState('2026-09-10', today, [{ status: 'partial' }] as Session[], due)).toBe('partial')
  })
  it('hoy comprometido y sin cumplir sigue en juego', () => {
    expect(dayState(today, today, [{ status: 'pending' }] as Session[], due)).toBe('future')
  })
  it('pasado comprometido sin cumplir es missed', () => {
    expect(dayState('2026-09-10', today, [], due)).toBe('missed')
    expect(dayState('2026-09-10', today, [{ status: 'missed' }] as Session[], [])).toBe('missed')
  })
})

describe('sesiones saltadas (días neutros)', () => {
  // Lunes 26 y martes 27 de octubre comprometidos; hoy miércoles 28 (comprometido).
  const goals = [{ id: 'g1', status: 'active' as const }]
  const blocks = [
    { id: 'b-mon', goalId: 'g1', weekday: 0 },
    { id: 'b-tue', goalId: 'g1', weekday: 1 },
    { id: 'b-wed', goalId: 'g1', weekday: 2 },
  ] as Pick<ScheduleBlock, 'id' | 'goalId' | 'weekday'>[]

  it('neutralDatesOf: solo fechas con todas sus sesiones saltadas', () => {
    const dates = neutralDatesOf(
      [
        { date: '2026-10-26', status: 'skipped', scheduleId: 'b-mon' },
        { date: '2026-10-27', status: 'skipped', scheduleId: 'b-tue' },
        { date: '2026-10-27', status: 'missed', scheduleId: null },
        { date: '2026-10-28', status: 'done', scheduleId: 'b-wed' },
      ] as Session[],
      blocks,
    )
    expect([...dates]).toEqual(['2026-10-26'])
  })

  describe('con dos metas el mismo día', () => {
    // Martes 27: A y B comprometidas. Solo A se saltó por adelantado desde la
    // Agenda; la sesión de B nunca se generó (no se abrió la app ese día).
    const twoGoals = [
      { id: 'gA', status: 'active' as const },
      { id: 'gB', status: 'active' as const },
    ]
    const twoBlocks = [
      { id: 'a-tue', goalId: 'gA', weekday: 1 },
      { id: 'b-tue', goalId: 'gB', weekday: 1 },
    ] as Pick<ScheduleBlock, 'id' | 'goalId' | 'weekday'>[]
    const aSkipped = { date: '2026-10-27', status: 'skipped', scheduleId: 'a-tue' }
    const bSkipped = { date: '2026-10-27', status: 'skipped', scheduleId: 'b-tue' }

    it('(a) A saltada y B sin fila → el día NO es neutro', () => {
      const sessions = [aSkipped] as Session[]
      expect(neutralDatesOf(sessions, twoBlocks).has('2026-10-27')).toBe(false)
      expect(dayState('2026-10-27', '2026-10-28', sessions, twoBlocks)).toBe('missed')
    })

    it('(b) A y B saltadas → el día es neutro', () => {
      const sessions = [aSkipped, bSkipped] as Session[]
      expect(neutralDatesOf(sessions, twoBlocks).has('2026-10-27')).toBe(true)
      expect(dayState('2026-10-27', '2026-10-28', sessions, twoBlocks)).toBe('free')
    })

    it('la racha se rompe si solo se saltó una de las dos', () => {
      // Martes 20 cumplido por ambas; martes 27 solo A saltada; hoy martes 3 nov sin cumplir aún.
      const done20 = [
        { date: '2026-10-20', status: 'done', scheduleId: 'a-tue' },
        { date: '2026-10-20', status: 'done', scheduleId: 'b-tue' },
      ]
      expect(globalStreak(twoGoals, twoBlocks, [...done20, aSkipped] as Session[], '2026-11-03')).toBe(0)
      expect(globalStreak(twoGoals, twoBlocks, [...done20, aSkipped, bSkipped] as Session[], '2026-11-03')).toBe(1)
    })

    it('un bloque de una meta pausada no hace falta saltarlo', () => {
      const withPaused = [twoGoals[0], { id: 'gB', status: 'paused' as const }]
      const active = activeBlocksOf(withPaused, twoBlocks)
      expect(neutralDatesOf([aSkipped] as Session[], active).has('2026-10-27')).toBe(true)
    })
  })

  it('un día saltado no rompe la racha (ni suma)', () => {
    const sessions = [
      { date: '2026-10-26', status: 'done', scheduleId: 'b-mon' },
      { date: '2026-10-27', status: 'skipped', scheduleId: 'b-tue' },
      { date: '2026-10-28', status: 'pending', scheduleId: 'b-wed' },
    ] as Session[]
    expect(globalStreak(goals, blocks, sessions, '2026-10-28')).toBe(1)
  })

  it('si el día saltado también tiene una sesión no cumplida, sí rompe', () => {
    const sessions = [
      { date: '2026-10-26', status: 'done', scheduleId: 'b-mon' },
      { date: '2026-10-27', status: 'skipped', scheduleId: 'b-tue' },
      { date: '2026-10-27', status: 'missed', scheduleId: null },
      { date: '2026-10-28', status: 'pending', scheduleId: 'b-wed' },
    ] as Session[]
    expect(globalStreak(goals, blocks, sessions, '2026-10-28')).toBe(0)
  })

  it('currentStreakCommitted acepta las fechas neutras', () => {
    const done = new Set(['2026-10-26'])
    const committed = new Set([0, 1, 2])
    expect(currentStreakCommitted(done, committed, '2026-10-28')).toBe(0)
    expect(currentStreakCommitted(done, committed, '2026-10-28', new Set(['2026-10-27']))).toBe(1)
  })

  it('bestStreakCommitted: un neutro en medio de 3 hechos no corta', () => {
    // Lu 26, Ma 27, Mi 28, Ju 29 comprometidos; Ma 27 neutro, el resto hechos.
    const done = new Set(['2026-10-26', '2026-10-28', '2026-10-29'])
    const committed = new Set([0, 1, 2, 3])
    expect(bestStreakCommitted(done, committed, '2026-10-26', '2026-10-29', new Set(['2026-10-27']))).toBe(3)
    expect(bestStreakCommitted(done, committed, '2026-10-26', '2026-10-29')).toBe(2)
  })

  it('dayState: un día con todas sus sesiones saltadas es free', () => {
    expect(
      dayState('2026-10-27', '2026-10-28', [{ status: 'skipped', scheduleId: 'b-tue' }] as Session[], [
        { id: 'b-tue' },
      ]),
    ).toBe('free')
  })

  it('dayState: una espontánea saltada en un día sin compromiso es free', () => {
    expect(
      dayState('2026-10-25', '2026-10-28', [{ status: 'skipped', scheduleId: null }] as Session[], []),
    ).toBe('free')
  })

  it('weekConsistency: las saltadas salen del comprometido', () => {
    const weekBlocks = [block(0), block(2), block(4)]
    const sessions = [
      session({ date: '2026-06-08', status: 'done' }),
      session({ date: '2026-06-10', status: 'skipped' }),
    ]
    expect(weekConsistency(weekBlocks, sessions, '2026-06-08')).toEqual({ done: 1, committed: 2 })
  })

  it('(c) weekConsistency: una espontánea saltada no resta del comprometido', () => {
    const weekBlocks = [block(0), block(2), block(4)]
    const sessions = [
      session({ date: '2026-06-08', status: 'done' }),
      session({ date: '2026-06-10', status: 'skipped', scheduleId: null }),
    ]
    expect(weekConsistency(weekBlocks, sessions, '2026-06-08')).toEqual({ done: 1, committed: 3 })
  })
})

describe('avance registrado desde el coach', () => {
  const day = '2026-06-10'
  it('prefiere la sesión trabajada de hoy de esa meta', () => {
    const list = [
      session({ id: 'otra-meta', goalId: 'g2', status: 'done' }),
      session({ id: 'ayer', date: '2026-06-09', status: 'done' }),
      session({ id: 'pend', status: 'pending' }),
      session({ id: 'hecha', status: 'done' }),
    ]
    expect(sessionForNote(list, 'g1', day)?.id).toBe('hecha')
  })
  it('usa la pendiente de hoy si no hay otra', () => {
    expect(sessionForNote([session({ id: 'pend' })], 'g1', day)?.id).toBe('pend')
  })
  it('sin sesión útil (saltada o perdida) devuelve null → sesión espontánea', () => {
    expect(sessionForNote([session({ status: 'skipped' }), session({ status: 'missed' })], 'g1', day)).toBeNull()
    expect(sessionForNote([], 'g1', day)).toBeNull()
  })
  it('suma la nota al avance existente con " · " y respeta el máximo', () => {
    expect(appendAccomplishment(null, ' Revisé mis gastos: 320.000 ')).toBe('Revisé mis gastos: 320.000')
    expect(appendAccomplishment('Leí el capítulo 2', 'Hice el resumen')).toBe('Leí el capítulo 2 · Hice el resumen')
    expect(appendAccomplishment('Hice el resumen', 'hice el resumen')).toBe('Hice el resumen')
    expect(appendAccomplishment('a'.repeat(ACCOMPLISHMENT_MAX), 'más')).toHaveLength(ACCOMPLISHMENT_MAX)
  })
})
