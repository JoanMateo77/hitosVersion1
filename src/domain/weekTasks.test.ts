import { describe, expect, it } from 'vitest'
import {
  capacityLabel,
  dayLoad,
  freeMinutesLeft,
  gapSuggestions,
  dueLabel,
  dueState,
  earlierThisWeek,
  fitsGap,
  lastWeekLeftovers,
  sortForWeek,
  surfacesToday,
  taskMeta,
  taskWeek,
  unscheduled,
  weekLoad,
} from '@/domain/weekTasks'
import type { Task } from '@/lib/types'

// 2026-11-30 = lunes · 2026-12-01 = martes · 2026-12-04 = viernes · 2026-12-06 = domingo
const MONDAY = '2026-11-30'
const TODAY = '2026-12-01'

let seq = 0
function task(p: Partial<Task> = {}): Task {
  seq += 1
  return {
    id: `t${seq}`,
    userId: 'u',
    goalId: null,
    title: `Tarea ${seq}`,
    planDate: null,
    weekStart: MONDAY,
    startTime: null,
    durationMin: null,
    dueDate: null,
    spentSeconds: 0,
    focusStartedAt: null,
    source: 'user',
    status: 'pending',
    createdAt: '2026-11-30T12:00:00Z',
    doneAt: null,
    area: null,
    ...p,
  }
}

describe('taskWeek', () => {
  it('con día, la semana es la de ese día aunque week_start diga otra cosa', () => {
    expect(taskWeek(task({ planDate: '2026-12-09', weekStart: MONDAY }))).toBe('2026-12-07')
  })
  it('sin día, la semana es la anotada', () => {
    expect(taskWeek(task({ planDate: null, weekStart: MONDAY }))).toBe(MONDAY)
  })
})

describe('unscheduled', () => {
  it('deja solo las tareas propias, pendientes y sin día de esa semana', () => {
    const keep = task()
    const res = unscheduled(
      [
        keep,
        task({ planDate: TODAY }),
        task({ status: 'done' }),
        task({ status: 'postponed' }),
        task({ source: 'goal' }),
        task({ weekStart: '2026-11-23' }),
      ],
      MONDAY,
    )
    expect(res).toEqual([keep])
  })
})

describe('fitsGap', () => {
  it('una tarea sin duración cabe en cualquier hueco', () => {
    expect(fitsGap(task(), 10)).toBe(true)
  })
  it('cabe si su duración es menor o igual al hueco', () => {
    expect(fitsGap(task({ durationMin: 30 }), 30)).toBe(true)
    expect(fitsGap(task({ durationMin: 45 }), 30)).toBe(false)
  })
})

describe('dayLoad', () => {
  it('suma lo estimado de las pendientes y cuenta aparte las que no tienen tiempo', () => {
    const load = dayLoad(
      [task({ durationMin: 60 }), task({ durationMin: 30 }), task(), task({ durationMin: 120, status: 'done' })],
      180,
    )
    expect(load).toEqual({ estimatedMin: 90, withoutEstimate: 1, freeMin: 180, over: false })
  })
  it('marca exceso cuando lo estimado supera lo libre', () => {
    expect(dayLoad([task({ durationMin: 240 })], 180)?.over).toBe(true)
  })
  it('sin ninguna tarea con duración no hay carga que mostrar', () => {
    expect(dayLoad([task()], 180)).toBeNull()
  })
})

describe('weekLoad', () => {
  it('resume las pendientes sin día de la semana', () => {
    expect(weekLoad([task({ durationMin: 60 }), task({ durationMin: 45 }), task()], MONDAY)).toEqual({
      count: 3,
      estimatedMin: 105,
      withoutEstimate: 1,
    })
  })
})

describe('dueState', () => {
  it('sin plazo', () => expect(dueState(task(), TODAY)).toBe('none'))
  it('a tiempo', () => expect(dueState(task({ dueDate: '2026-12-04' }), TODAY)).toBe('ok'))
  it('vence hoy', () => expect(dueState(task({ dueDate: TODAY }), TODAY)).toBe('today'))
  it('vencida', () => expect(dueState(task({ dueDate: MONDAY }), TODAY)).toBe('overdue'))
  it('planeada después del plazo', () => {
    expect(dueState(task({ dueDate: '2026-12-03', planDate: '2026-12-04' }), TODAY)).toBe('plannedLate')
  })
  it('una tarea hecha no avisa de su plazo', () => {
    expect(dueState(task({ dueDate: MONDAY, status: 'done' }), TODAY)).toBe('none')
  })
})

describe('dueLabel', () => {
  it('nombra el día dentro de la semana próxima', () => {
    expect(dueLabel(task({ dueDate: '2026-12-04' }), TODAY)).toBe('Vence el viernes')
  })
  it('hoy, mañana y ayer', () => {
    expect(dueLabel(task({ dueDate: TODAY }), TODAY)).toBe('Vence hoy')
    expect(dueLabel(task({ dueDate: '2026-12-02' }), TODAY)).toBe('Vence mañana')
    expect(dueLabel(task({ dueDate: MONDAY }), TODAY)).toBe('Venció ayer')
  })
  it('más lejos, la fecha corta', () => {
    expect(dueLabel(task({ dueDate: '2026-12-20' }), TODAY)).toBe('Vence el 20 dic')
    expect(dueLabel(task({ dueDate: '2026-11-20' }), TODAY)).toBe('Venció el 20 nov')
  })
  it('sin plazo no hay texto', () => expect(dueLabel(task(), TODAY)).toBeNull())
})

describe('surfacesToday', () => {
  it('una tarea sin día sube a hoy si su plazo es hoy o ya pasó', () => {
    expect(surfacesToday(task({ dueDate: TODAY }), TODAY)).toBe(true)
    expect(surfacesToday(task({ dueDate: MONDAY }), TODAY)).toBe(true)
  })
  it('no sube si el plazo es futuro, si ya tiene día o si está hecha', () => {
    expect(surfacesToday(task({ dueDate: '2026-12-04' }), TODAY)).toBe(false)
    expect(surfacesToday(task({ dueDate: TODAY, planDate: '2026-12-03' }), TODAY)).toBe(false)
    expect(surfacesToday(task({ dueDate: TODAY, status: 'done' }), TODAY)).toBe(false)
  })
})

describe('sortForWeek', () => {
  it('pone primero lo que vence antes y deja al final lo que no tiene plazo', () => {
    const none = task({ title: 'sin plazo' })
    const friday = task({ title: 'viernes', dueDate: '2026-12-04' })
    const overdue = task({ title: 'vencida', dueDate: MONDAY })
    expect(sortForWeek([none, friday, overdue]).map((t) => t.title)).toEqual(['vencida', 'viernes', 'sin plazo'])
  })
  it('a igual plazo manda cuándo se anotó, no la posición en la lista', () => {
    const late = task({ title: 'tarde', createdAt: '2026-12-01T10:00:00Z' })
    const early = task({ title: 'temprano', createdAt: '2026-11-30T10:00:00Z' })
    expect(sortForWeek([late, early]).map((t) => t.title)).toEqual(['temprano', 'tarde'])
  })
  it('conserva el orden de llegada entre tareas sin plazo', () => {
    const a = task({ title: 'a' })
    const b = task({ title: 'b' })
    expect(sortForWeek([a, b])).toEqual([a, b])
  })
})

describe('lastWeekLeftovers', () => {
  it('trae las pendientes sin día de la semana anterior', () => {
    const left = task({ weekStart: '2026-11-23' })
    const res = lastWeekLeftovers(
      [left, task({ weekStart: '2026-11-23', status: 'done' }), task({ weekStart: MONDAY }), task({ weekStart: '2026-11-16' })],
      MONDAY,
    )
    expect(res).toEqual([left])
  })
  it('incluye las que tenían día la semana anterior y no se hicieron', () => {
    const left = task({ planDate: '2026-11-27', weekStart: null })
    expect(lastWeekLeftovers([left], MONDAY)).toEqual([left])
  })
})

describe('earlierThisWeek', () => {
  it('trae las pendientes de días anteriores de esta semana', () => {
    const monday = task({ planDate: MONDAY })
    const res = earlierThisWeek([monday, task({ planDate: TODAY }), task({ planDate: '2026-11-27' }), task()], TODAY)
    expect(res).toEqual([monday])
  })
})

describe('taskMeta', () => {
  it('une hora, duración y plazo en una línea', () => {
    expect(taskMeta(task({ planDate: TODAY, startTime: '15:00', durationMin: 60, dueDate: '2026-12-04' }), TODAY)).toBe(
      '3:00 pm · 1 h · Vence el viernes',
    )
  })
  it('una tarea de hoy sin nada conserva "Sin hora"', () => {
    expect(taskMeta(task({ planDate: TODAY }), TODAY)).toBe('Sin hora')
  })
  it('una tarea de la semana sin nada no inventa texto', () => {
    expect(taskMeta(task(), TODAY)).toBe('')
  })
})

describe('gapSuggestions', () => {
  it('solo las que caben, con tiempo primero y las largas antes, hasta el límite', () => {
    const long = task({ title: 'larga', durationMin: 60 })
    const short = task({ title: 'corta', durationMin: 15 })
    const none = task({ title: 'sin tiempo' })
    const tooLong = task({ title: 'no cabe', durationMin: 120 })
    expect(gapSuggestions([none, short, tooLong, long], MONDAY, 90).map((t) => t.title)).toEqual(['larga', 'corta', 'sin tiempo'])
    expect(gapSuggestions([none, short, long], MONDAY, 90, 2)).toHaveLength(2)
  })
})

describe('freeMinutesLeft', () => {
  it('cuenta desde ahora hasta las 10 pm sin lo ocupado', () => {
    expect(freeMinutesLeft([{ startMin: 19 * 60, endMin: 20 * 60 }], 18 * 60)).toBe(180)
  })
  it('antes de las 6 am cuenta desde las 6; después de las 10 pm no queda nada', () => {
    expect(freeMinutesLeft([], 60)).toBe(16 * 60)
    expect(freeMinutesLeft([], 23 * 60)).toBe(0)
  })
})

describe('capacityLabel', () => {
  it('dice cuánto suman y cuánto queda', () => {
    expect(capacityLabel({ estimatedMin: 240, withoutEstimate: 0, freeMin: 180, over: true })).toBe(
      'Tus tareas suman 4 h; te quedan 3 h libres.',
    )
  })
  it('nombra las que no tienen tiempo y el día sin tiempo libre', () => {
    expect(capacityLabel({ estimatedMin: 30, withoutEstimate: 2, freeMin: 0, over: true })).toBe(
      'Tus tareas suman 30 min (2 sin tiempo); no te queda tiempo libre hoy.',
    )
  })
})
