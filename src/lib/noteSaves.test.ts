import { beforeEach, describe, expect, it } from 'vitest'
import { claimNoteSaves, isSendingNote, MAX_NOTE_LINES, openNoteLine } from './noteSaves'

beforeEach(() => {
  claimNoteSaves(null)
  claimNoteSaves('user-a')
})

describe('registro de guardados de notas', () => {
  it('al cambiar de cuenta no queda nada de la anterior', () => {
    openNoteLine('n1', null).pending = 1
    claimNoteSaves('user-b')
    expect(isSendingNote('n1')).toBe(false)
  })

  it('suelta las más antiguas al pasar el tope, nunca las que tienen envíos pendientes', () => {
    const busy = openNoteLine('busy', null)
    busy.pending = 1
    const idle = openNoteLine('idle', null)
    for (let i = 0; i < MAX_NOTE_LINES; i++) openNoteLine(`n${i}`, null)
    expect(openNoteLine('busy', null)).toBe(busy)
    expect(openNoteLine('idle', null)).not.toBe(idle)
  })
})
