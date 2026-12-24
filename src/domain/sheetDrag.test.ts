import { describe, expect, it } from 'vitest'
import { dragVelocity, shouldDismiss } from './sheetDrag'

describe('shouldDismiss', () => {
  it('cierra al arrastrar lejos aunque sea despacio', () => {
    expect(shouldDismiss(120, 0)).toBe(true)
  })
  it('cierra con un tirón corto y rápido hacia abajo', () => {
    expect(shouldDismiss(30, 0.9)).toBe(true)
  })
  it('no cierra si al soltar el dedo iba de vuelta hacia arriba', () => {
    expect(shouldDismiss(120, -0.6)).toBe(false)
  })
  it('un arrastre corto y lento vuelve a su sitio', () => {
    expect(shouldDismiss(30, 0.1)).toBe(false)
  })
})

describe('dragVelocity', () => {
  it('mide solo el último tramo del gesto', () => {
    const samples = [
      { t: 0, y: 0 },
      { t: 400, y: 10 },
      { t: 440, y: 30 },
      { t: 480, y: 50 },
    ]
    expect(dragVelocity(samples, 480)).toBeCloseTo(0.5)
  })
  it('si el dedo se quedó quieto antes de soltar, no hay velocidad', () => {
    expect(dragVelocity([{ t: 0, y: 0 }, { t: 50, y: 60 }], 400)).toBe(0)
  })
})
