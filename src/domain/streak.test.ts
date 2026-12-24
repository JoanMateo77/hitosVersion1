import { describe, expect, it } from 'vitest'
import { bestStreak, currentStreak, type DayMark } from '@/domain/streak'

const TODAY = '2026-06-10'
const marks = (byDate: Record<string, DayMark>, fallback: DayMark = 'missed') => (date: string) => byDate[date] ?? fallback

describe('currentStreak', () => {
  it('hoy sin cumplir no rompe la racha', () => {
    expect(currentStreak(TODAY, marks({ '2026-06-09': 'done', '2026-06-08': 'done' }))).toBe(2)
  })
  it('los días neutros ni suman ni rompen', () => {
    expect(currentStreak(TODAY, marks({ '2026-06-10': 'done', '2026-06-09': 'neutral', '2026-06-08': 'done' }))).toBe(2)
  })
  it('un día sin cumplir antes de hoy la corta', () => {
    expect(currentStreak(TODAY, marks({ '2026-06-10': 'done', '2026-06-08': 'done' }))).toBe(1)
  })
  it('se detiene en un año, cuente o no hoy', () => {
    expect(currentStreak(TODAY, marks({}, 'done'))).toBe(365)
    expect(currentStreak(TODAY, marks({ [TODAY]: 'missed' }, 'done'))).toBe(365)
    expect(currentStreak(TODAY, marks({}, 'neutral'))).toBe(0)
  })
})

describe('bestStreak', () => {
  it('se queda con el tramo más largo de la ventana', () => {
    const mark = marks({ '2026-06-10': 'done', '2026-06-08': 'done', '2026-06-07': 'neutral', '2026-06-06': 'done' })
    expect(bestStreak('2026-06-01', TODAY, mark)).toBe(2)
  })
  it('una ventana invertida da 0', () => {
    expect(bestStreak(TODAY, '2026-06-01', marks({}, 'done'))).toBe(0)
  })
})
