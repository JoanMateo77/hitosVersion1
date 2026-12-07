import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { EstimateStats } from '@/domain/estimateStats'
import { addDays } from '@/lib/date'
import { TaskTimeStats } from './TaskTimeStats'

const weeks = Array.from({ length: 8 }, (_, i) => ({
  weekStart: addDays('2026-10-12', i * 7),
  estimatedMin: 0,
  actualMin: 0,
  count: 0,
}))

const base: EstimateStats = {
  weeks,
  trend: null,
  missingForTrend: 3,
  byArea: [],
  thisWeek: { done: 1, total: 3, dueKept: 0, dueTotal: 0 },
}

const render = (stats: Partial<EstimateStats>) => renderToStaticMarkup(h(TaskTimeStats, { stats: { ...base, ...stats } }))

describe('TaskTimeStats', () => {
  it('sin tendencia explica cuántas tareas faltan y no dibuja el gráfico vacío', () => {
    const html = render({})
    expect(html).toContain('Te faltan 3.')
    expect(html).not.toContain('tt-chart')
    expect(html).toContain('1 de 3')
    expect(html).not.toContain('dentro del plazo')
  })

  it('con datos: frase, leyenda de las dos series y nombre accesible por semana', () => {
    const html = render({
      trend: { count: 5, ratio: 1.2, sentence: 'Tus tareas suelen tomar un 20 % más de lo que estimas.' },
      weeks: weeks.map((w, i) => (i === 7 ? { ...w, estimatedMin: 60, actualMin: 75, count: 2 } : w)),
      byArea: [{ area: 'carrera', actualMin: 75 }],
      thisWeek: { done: 2, total: 3, dueKept: 1, dueTotal: 2 },
    })
    expect(html).toContain('un 20 % más')
    expect(html).toContain('Estimado')
    expect(html).toContain('Real')
    expect(html).toContain('estimado 1 h, real 1 h 15 min')
    expect(html).toContain('Carrera')
    expect(html).toContain('dentro del plazo')
  })
})
