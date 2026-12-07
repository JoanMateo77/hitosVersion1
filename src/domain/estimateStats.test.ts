import { describe, expect, it } from 'vitest'
import type { Task } from '@/lib/types'
import { captureHint, estimateStats, estimateTrend } from '@/domain/estimateStats'

// 2026-12-01 = martes; su semana empieza el lunes 2026-11-30.
const TODAY = '2026-12-01'

let seq = 0
function task(p: Partial<Task> = {}): Task {
  seq += 1
  return {
    id: `t${seq}`,
    userId: 'u',
    goalId: null,
    title: `Tarea ${seq}`,
    planDate: TODAY,
    weekStart: null,
    startTime: null,
    durationMin: null,
    dueDate: null,
    spentSeconds: 0,
    focusStartedAt: null,
    source: 'user',
    status: 'pending',
    createdAt: '2026-11-30T12:00:00Z',
    doneAt: null,
    area: 'carrera',
    ...p,
  }
}

const done = (p: Partial<Task> = {}) => task({ status: 'done', doneAt: '2026-12-01T15:00:00Z', ...p })

describe('estimateTrend', () => {
  it('necesita cinco tareas con estimado y tiempo real', () => {
    const four = Array.from({ length: 4 }, () => done({ durationMin: 30, spentSeconds: 2160 }))
    expect(estimateTrend(four)).toBeNull()
  })

  it('dice cuánto más toman las tareas', () => {
    const five = Array.from({ length: 5 }, () => done({ durationMin: 30, spentSeconds: 2160 }))
    const trend = estimateTrend(five)
    expect(trend?.ratio).toBeCloseTo(1.2)
    expect(trend?.sentence).toBe('Tus tareas suelen tomar un 20 % más de lo que estimas.')
  })

  it('cerca de lo estimado lo dice sin cifra', () => {
    const five = Array.from({ length: 5 }, () => done({ durationMin: 60, spentSeconds: 3700 }))
    expect(estimateTrend(five)?.sentence).toBe('Sueles estimar bien: tus tareas toman más o menos lo que calculas.')
  })

  it('las tachadas sin enfoque no cuentan', () => {
    const tasks = Array.from({ length: 5 }, () => done({ durationMin: 30 }))
    expect(estimateTrend(tasks)).toBeNull()
  })
})

describe('captureHint', () => {
  it('solo avisa si suele quedarse corta de forma clara', () => {
    expect(captureHint({ count: 5, ratio: 1.2, sentence: '' })).toBe('Sueles tardar un poco más de lo que estimas.')
    expect(captureHint({ count: 5, ratio: 1.05, sentence: '' })).toBeNull()
    expect(captureHint(null)).toBeNull()
  })
})

describe('estimateStats', () => {
  it('ocho semanas, la última es la actual, con estimado y real', () => {
    const stats = estimateStats([done({ durationMin: 30, spentSeconds: 2700 })], TODAY)
    expect(stats.weeks).toHaveLength(8)
    expect(stats.weeks[7]).toEqual({ weekStart: '2026-11-30', estimatedMin: 30, actualMin: 45, count: 1 })
    expect(stats.weeks[0].weekStart).toBe('2026-10-12')
    expect(stats.missingForTrend).toBe(4)
  })

  it('lo hecho antes de las ocho semanas no entra', () => {
    const stats = estimateStats([done({ durationMin: 30, spentSeconds: 2700, doneAt: '2026-09-01T15:00:00Z' })], TODAY)
    expect(stats.weeks.every((w) => w.count === 0)).toBe(true)
    expect(stats.byArea).toEqual([])
  })

  it('tiempo real por área, de mayor a menor, aunque no tenga estimado', () => {
    const stats = estimateStats(
      [
        done({ area: 'salud', spentSeconds: 600 }),
        done({ area: 'carrera', spentSeconds: 3600 }),
        done({ area: 'carrera', spentSeconds: 1800, durationMin: 30 }),
      ],
      TODAY,
    )
    expect(stats.byArea).toEqual([
      { area: 'carrera', actualMin: 90 },
      { area: 'salud', actualMin: 10 },
    ])
  })

  it('semana: hechas de anotadas; plazos cumplidos sobre los ya resueltos', () => {
    const stats = estimateStats(
      [
        done({ dueDate: '2026-12-02' }),
        done({ dueDate: '2026-11-30' }),
        task({ planDate: null, weekStart: '2026-11-30', dueDate: '2026-12-04' }),
        task({ planDate: '2026-11-30', dueDate: '2026-11-30' }),
        task({ status: 'postponed' }),
        task({ planDate: '2026-11-23' }),
        task({ source: 'goal' }),
      ],
      TODAY,
    )
    expect(stats.thisWeek).toEqual({ done: 2, total: 4, dueKept: 1, dueTotal: 3 })
  })
})
