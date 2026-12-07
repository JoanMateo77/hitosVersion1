import { describe, expect, it } from 'vitest'
import {
  clampMinutes,
  closedSpent,
  cycleRemaining,
  formatCountdown,
  isStale,
  openSeconds,
  spentLabel,
} from '@/domain/taskFocus'

const NOW = new Date('2026-12-06T15:00:00Z')
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString()

describe('openSeconds', () => {
  it('cero si no corre', () => expect(openSeconds({ spentSeconds: 0, focusStartedAt: null }, NOW)).toBe(0))
  it('segundos desde que empezó', () => expect(openSeconds({ spentSeconds: 0, focusStartedAt: minutesAgo(10) }, NOW)).toBe(600))
  it('un reloj del dispositivo atrasado no da negativo', () => {
    expect(openSeconds({ spentSeconds: 0, focusStartedAt: '2026-12-06T16:00:00Z' }, NOW)).toBe(0)
  })
})

describe('closedSpent', () => {
  it('suma el intervalo abierto a lo acumulado', () => {
    expect(closedSpent({ spentSeconds: 300, focusStartedAt: minutesAgo(20) }, NOW, 25)).toBe(1500)
  })
  it('un cronómetro olvidado más de 4 h cuenta un solo ciclo', () => {
    const clock = { spentSeconds: 60, focusStartedAt: minutesAgo(5 * 60) }
    expect(isStale(clock, NOW)).toBe(true)
    expect(closedSpent(clock, NOW, 25)).toBe(60 + 25 * 60)
  })
  it('justo en 4 h aún cuenta lo real', () => {
    expect(closedSpent({ spentSeconds: 0, focusStartedAt: minutesAgo(240) }, NOW, 25)).toBe(4 * 3600)
  })
})

describe('cycleRemaining', () => {
  it('descuenta lo corrido y lo hecho antes de la pausa', () => {
    expect(cycleRemaining({ spentSeconds: 0, focusStartedAt: minutesAgo(5) }, NOW, 25, 600)).toBe(600)
  })
  it('nunca baja de cero', () => {
    expect(cycleRemaining({ spentSeconds: 0, focusStartedAt: minutesAgo(40) }, NOW, 25)).toBe(0)
  })
})

describe('clampMinutes', () => {
  it('redondea y acota', () => {
    expect(clampMinutes(37.6, { min: 5, max: 120 })).toBe(38)
    expect(clampMinutes(0, { min: 5, max: 120 })).toBe(5)
    expect(clampMinutes(500, { min: 5, max: 120 })).toBe(120)
    expect(clampMinutes(Number.NaN, { min: 5, max: 120 })).toBe(5)
  })
})

describe('spentLabel', () => {
  it('con estimado y tiempo', () => expect(spentLabel(2400, 60)).toBe('Llevas 40 min de 1 h'))
  it('menos de un minuto', () => expect(spentLabel(20, 30)).toBe('Llevas menos de 1 min de 30 min'))
  it('sin estimado o sin tiempo no dice nada', () => {
    expect(spentLabel(2400, null)).toBeNull()
    expect(spentLabel(0, 60)).toBeNull()
  })
})

describe('formatCountdown', () => {
  it('minutos y segundos', () => {
    expect(formatCountdown(1500)).toBe('25:00')
    expect(formatCountdown(65)).toBe('1:05')
    expect(formatCountdown(-3)).toBe('0:00')
  })
})
