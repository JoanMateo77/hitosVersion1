import { beforeEach, describe, expect, it } from 'vitest'
import type { Note } from '@/lib/types'
import { claimNoteSaves, isSendingNote, linkNoteLine, MAX_NOTE_LINES, openNoteLine } from './noteSaves'

const note = (id: string) => ({ id }) as Note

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

  it('una fila que aún no sabe qué hay en la base toma la nota que la pantalla leyó', () => {
    openNoteLine('n1', null).pending = 1
    expect(openNoteLine('n1', note('n1')).saved).toEqual(note('n1'))
  })

  it('si el alta repetida fue a otra nota, la original tiene su propia fila', () => {
    const line = openNoteLine('original', null)
    line.saved = note('copia')
    linkNoteLine('copia', line)
    line.pending = 1

    const own = openNoteLine('original', note('original'))
    expect(own).not.toBe(line)
    expect(own.saved).toEqual(note('original'))
    expect(openNoteLine('copia', note('copia'))).toBe(line)
    expect(line.saved).toEqual(note('copia'))
  })
})
