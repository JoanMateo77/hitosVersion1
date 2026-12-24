import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls: { op: string; payload: unknown; filters: [string, string, unknown][] }[] = []
let results: { data?: unknown; error: { code?: string; message: string } | null }[] = []

const row = (over: Record<string, unknown> = {}) => ({
  id: 't1',
  user_id: 'u',
  goal_id: null,
  title: 'Llamar al banco',
  plan_date: null,
  source: 'user',
  status: 'pending',
  created_at: '2026-11-30T12:00:00Z',
  done_at: null,
  ...over,
})

/** Cada consulta consume la siguiente respuesta preparada; sin respuesta, devuelve lo enviado como fila. */
function query(op: string, payload: unknown) {
  const call = { op, payload, filters: [] as [string, string, unknown][] }
  calls.push(call)
  const next = () =>
    results.shift() ?? { data: op === 'select' ? [] : row((payload ?? {}) as Record<string, unknown>), error: null }
  const chain = {
    eq: (c: string, v: unknown) => (call.filters.push(['eq', c, v]), chain),
    is: (c: string, v: unknown) => (call.filters.push(['is', c, v]), chain),
    in: (c: string, v: unknown) => (call.filters.push(['in', c, v]), chain),
    gte: (c: string, v: unknown) => (call.filters.push(['gte', c, v]), chain),
    lte: (c: string, v: unknown) => (call.filters.push(['lte', c, v]), chain),
    order: () => chain,
    select: () => chain,
    single: () => Promise.resolve(next()),
    then: (resolve: (r: unknown) => unknown) => Promise.resolve(next()).then(resolve),
  }
  return chain
}

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => query('select', null),
      insert: (payload: unknown) => query('insert', payload),
      update: (payload: unknown) => query('update', payload),
    }),
  },
}))

const { createTask, listTasksForAgenda, listTasksForWeek, moveTaskToWeek, moveTasksToWeek, updateTask, WeekTasksUnavailableError } =
  await import('./tasks')

const missingColumn = { error: { code: 'PGRST204', message: "Could not find the 'week_start' column" } }
const MONDAY = '2026-11-30'

beforeEach(() => {
  calls.length = 0
  results = []
})

describe('createTask', () => {
  it('guarda una tarea de la semana sin día, con tiempo y plazo', async () => {
    const task = await createTask('u', {
      title: 'Enviar informe',
      planDate: null,
      weekStart: MONDAY,
      durationMin: 60,
      dueDate: '2026-12-04',
    })
    expect(calls[0].payload).toEqual({
      user_id: 'u',
      title: 'Enviar informe',
      plan_date: null,
      source: 'user',
      week_start: MONDAY,
      duration_min: 60,
      due_date: '2026-12-04',
    })
    expect(task).toMatchObject({ planDate: null, weekStart: MONDAY, durationMin: 60, dueDate: '2026-12-04' })
  })

  it('una tarea con día no guarda week_start', async () => {
    await createTask('u', { title: 'Hoy', planDate: '2026-12-01', weekStart: MONDAY })
    expect(calls[0].payload).not.toHaveProperty('week_start')
  })

  it('sin la migración 0023, una tarea sin día falla con un error propio y no reintenta', async () => {
    results = [missingColumn]
    await expect(createTask('u', { title: 'x', planDate: null, weekStart: MONDAY })).rejects.toBeInstanceOf(
      WeekTasksUnavailableError,
    )
    expect(calls).toHaveLength(1)
  })

  it('sin la migración 0023, una tarea de hoy se guarda sin tiempo ni plazo y conserva el área', async () => {
    results = [missingColumn]
    await createTask('u', { title: 'x', planDate: '2026-12-01', durationMin: 30, dueDate: '2026-12-04', area: 'salud' })
    expect(calls[1].payload).toEqual({ user_id: 'u', title: 'x', plan_date: '2026-12-01', source: 'user', area: 'salud' })
  })

  it('sin la 0022 ni la 0023, se guarda solo con las columnas base', async () => {
    results = [missingColumn, missingColumn]
    await createTask('u', { title: 'x', planDate: '2026-12-01', durationMin: 30, area: 'salud' })
    expect(calls[2].payload).toEqual({ user_id: 'u', title: 'x', plan_date: '2026-12-01', source: 'user' })
  })
})

describe('listTasksForWeek', () => {
  it('une lo que tiene día en la semana con lo anotado sin día', async () => {
    results = [
      { data: [row({ id: 'a', plan_date: '2026-12-02', start_time: '15:00:00' })], error: null },
      { data: [row({ id: 'b', week_start: MONDAY, spent_seconds: 90 })], error: null },
    ]
    const { tasks, available } = await listTasksForWeek('u', MONDAY)
    expect(available).toBe(true)
    expect(tasks.map((t) => t.id)).toEqual(['a', 'b'])
    expect(tasks[0].startTime).toBe('15:00')
    expect(tasks[1].spentSeconds).toBe(90)
    expect(calls[0].filters).toContainEqual(['lte', 'plan_date', '2026-12-06'])
    expect(calls[1].filters).toContainEqual(['is', 'plan_date', null])
  })

  it('sin la migración 0023 devuelve lo que tiene día y avisa que la semana no está disponible', async () => {
    results = [{ data: [row({ id: 'a', plan_date: '2026-12-02' })], error: null }, { ...missingColumn, data: null }]
    const { tasks, available } = await listTasksForWeek('u', MONDAY)
    expect(available).toBe(false)
    expect(tasks.map((t) => t.id)).toEqual(['a'])
  })
})

describe('listTasksForAgenda', () => {
  it('suma a las del rango las sin día de su semana', async () => {
    results = [
      { data: [row({ id: 'a', plan_date: '2026-12-02' })], error: null },
      { data: [row({ id: 'b', week_start: MONDAY })], error: null },
    ]
    const { tasks, available } = await listTasksForAgenda('u', '2026-12-02', '2026-12-02')
    expect(available).toBe(true)
    expect(tasks.map((t) => t.id)).toEqual(['a', 'b'])
    expect(calls[1].filters).toContainEqual(['gte', 'week_start', MONDAY])
    expect(calls[1].filters).toContainEqual(['lte', 'week_start', MONDAY])
  })

  it('en un mes trae las sin día de todas sus semanas, no solo de la primera', async () => {
    await listTasksForAgenda('u', MONDAY, '2027-01-10')
    const undated = calls.find((c) => c.filters.some(([op, col]) => op === 'is' && col === 'plan_date'))
    expect(undated?.filters).toContainEqual(['gte', 'week_start', MONDAY])
    expect(undated?.filters).toContainEqual(['lte', 'week_start', '2027-01-04'])
  })

  it('sin la migración 0023 devuelve las que tienen día', async () => {
    results = [{ data: [row({ id: 'a', plan_date: '2026-12-02' })], error: null }, missingColumn]
    const { tasks, available } = await listTasksForAgenda('u', MONDAY, '2026-12-06')
    expect(available).toBe(false)
    expect(tasks.map((t) => t.id)).toEqual(['a'])
  })
})

describe('mover a la semana', () => {
  it('quita el día y la hora y anota la semana', async () => {
    await moveTaskToWeek('t1', MONDAY)
    expect(calls[0].payload).toEqual({ plan_date: null, start_time: null, week_start: MONDAY })
  })

  it('sin tareas no consulta', async () => {
    await moveTasksToWeek([], MONDAY)
    expect(calls).toHaveLength(0)
  })

  it('mueve varias de una vez', async () => {
    await moveTasksToWeek(['a', 'b'], MONDAY)
    expect(calls[0].filters).toContainEqual(['in', 'id', ['a', 'b']])
  })
})

describe('updateTask', () => {
  it('solo manda lo que cambia y permite vaciar un campo', async () => {
    await updateTask('t1', { durationMin: null, dueDate: '2026-12-04' })
    expect(calls[0].payload).toEqual({ duration_min: null, due_date: '2026-12-04' })
  })

  it('volver a la semana quita el día y la hora en el mismo cambio', async () => {
    await updateTask('t1', { planDate: null, weekStart: MONDAY, startTime: '10:00' })
    expect(calls[0].payload).toEqual({ plan_date: null, week_start: MONDAY, start_time: null })
  })

  it('pasar a un día conserva la hora indicada', async () => {
    await updateTask('t1', { planDate: '2026-12-02', startTime: '10:00' })
    expect(calls[0].payload).toEqual({ plan_date: '2026-12-02', start_time: '10:00' })
  })
})
