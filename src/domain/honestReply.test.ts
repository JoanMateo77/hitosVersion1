import { describe, expect, it } from 'vitest'
import { honestReply } from './honestReply'

describe('honestReply', () => {
  it('leaves a proposal untouched', () => {
    expect(honestReply('Te propongo quitar la etapa de ergonomía.')).toBe('Te propongo quitar la etapa de ergonomía.')
  })

  it('rewrites a leading claim as a proposal', () => {
    expect(honestReply('Agregué etapas para pausas activas.')).toBe('Te propongo etapas para pausas activas.')
    expect(honestReply('Listo, quité la etapa de ergonomía.')).toBe('Te propongo la etapa de ergonomía.')
  })

  it('rewrites claims in the middle of the reply', () => {
    expect(honestReply('Entiendo. Ya he registrado tu avance.')).toBe('Entiendo. Te propongo tu avance.')
    expect(honestReply('Como pediste, cambié el orden.')).toBe('Como pediste, propongo el orden.')
  })

  it('covers the verbs the goal coach uses for a whole path', () => {
    expect(honestReply('Te armé el camino completo hasta tener tus gafas.')).toBe('Te propongo el camino completo hasta tener tus gafas.')
    expect(honestReply('He preparado el camino completo.')).toBe('Te propongo el camino completo.')
    expect(honestReply('Te armo el camino paso a paso.')).toBe('Te armo el camino paso a paso.')
  })

  it('covers the verbs the day planner uses for moving and blocking time', () => {
    expect(honestReply('Entendido, aparté el tiempo de 12:00 pm a 2:00 pm.')).toBe('Entendido, propongo el tiempo de 12:00 pm a 2:00 pm.')
    expect(honestReply('Adelanté el crédito y moví el gimnasio.')).toBe('Te propongo el crédito y propongo el gimnasio.')
    expect(honestReply('He bloqueado la tarde.')).toBe('Te propongo la tarde.')
    expect(honestReply('Te propongo el informe y fijé el taller a las 6:00 pm.')).toBe('Te propongo el informe y propongo el taller a las 6:00 pm.')
  })

  it('does not touch words that only contain a claim verb', () => {
    expect(honestReply('Un camino bien organizado ayuda.')).toBe('Un camino bien organizado ayuda.')
  })
})
