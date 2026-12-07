import { describe, expect, it } from 'vitest'
import { dropPatch, dropTarget, undoPatch } from '@/domain/taskDrop'
import type { Task } from '@/lib/types'

const MONDAY = '2026-11-30'
const TODAY = '2026-12-01'

const task = (p: Partial<Task> = {}): Task => ({
  id: 't',
  userId: 'u',
  goalId: null,
  title: 'Tarea',
  planDate: null,
  weekStart: MONDAY,
  startTime: null,
  durationMin: null,
  dueDate: null,
  spentSeconds: 0,
  focusStartedAt: null,
  source: 'user',
  status: 'pending',
  createdAt: '2026-11-30T00:00:00Z',
  doneAt: null,
  area: null,
  ...p,
})

describe('dropPatch', () => {
  it('de la semana a hoy', () => {
    expect(dropPatch(task(), 'today', TODAY, MONDAY)).toEqual({ planDate: TODAY })
  })
  it('de hoy a la semana conserva su semana', () => {
    expect(dropPatch(task({ planDate: TODAY, weekStart: null }), 'week', TODAY, MONDAY)).toEqual({
      planDate: null,
      weekStart: MONDAY,
    })
  })
  it('a un día conserva la hora; a "Sin hora" la quita', () => {
    const timed = task({ planDate: TODAY, startTime: '09:00' })
    expect(dropPatch(timed, dropTarget('2026-12-03', 'day'), TODAY, MONDAY)).toEqual({ planDate: '2026-12-03', startTime: '09:00' })
    expect(dropPatch(timed, dropTarget(TODAY, 'untimed'), TODAY, MONDAY)).toEqual({ planDate: TODAY, startTime: null })
  })
  it('a una hora, redondeada a 15 min', () => {
    expect(dropPatch(task(), dropTarget(TODAY, 'at', '15:38'), TODAY, MONDAY)).toEqual({ planDate: TODAY, startTime: '15:45' })
    expect(dropPatch(task(), dropTarget(TODAY, 'at', '23:58'), TODAY, MONDAY)).toEqual({ planDate: TODAY, startTime: '23:45' })
  })
  it('sin cambio o destino desconocido no hace nada', () => {
    expect(dropPatch(task({ planDate: TODAY }), 'today', TODAY, MONDAY)).toBeNull()
    expect(dropPatch(task(), 'week', TODAY, MONDAY)).toBeNull()
    expect(dropPatch(task(), 'nada', TODAY, MONDAY)).toBeNull()
  })
})

describe('undoPatch', () => {
  it('devuelve día, hora y semana previos', () => {
    const t = task()
    expect(undoPatch(t, { planDate: TODAY })).toEqual({ planDate: null, startTime: null, weekStart: MONDAY })
    const dated = task({ planDate: TODAY, startTime: '10:00' })
    expect(undoPatch(dated, { planDate: '2026-12-02', startTime: '11:00' })).toEqual({ planDate: TODAY, startTime: '10:00' })
  })
})
