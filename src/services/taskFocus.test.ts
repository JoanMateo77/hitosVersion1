import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls: { table: string; op: string; payload: unknown; filters: unknown[][] }[] = []
let results: { data?: unknown; error: { code?: string; message: string } | null }[] = []

const row = (over: Record<string, unknown> = {}) => ({
  id: 't1',
  user_id: 'u',
  goal_id: null,
  title: 'Enviar informe',
  plan_date: '2026-12-01',
  source: 'user',
  status: 'pending',
  created_at: '2026-11-30T12:00:00Z',
  done_at: null,
  week_start: null,
  start_time: null,
  duration_min: 60,
  due_date: null,
  spent_seconds: 600,
  focus_started_at: null,
  ...over,
})

/** Cada consulta consume la siguiente respuesta preparada; sin respuesta, devuelve lo enviado como fila. */
function query(table: string, op: string, payload: unknown) {
  const call = { table, op, payload, filters: [] as unknown[][] }
  calls.push(call)
  const next = () =>
    results.shift() ?? { data: op === 'select' ? [] : row((payload ?? {}) as Record<string, unknown>), error: null }
  const chain = {
    eq: (...a: unknown[]) => (call.filters.push(['eq', ...a]), chain),
    neq: (...a: unknown[]) => (call.filters.push(['neq', ...a]), chain),
    is: (...a: unknown[]) => (call.filters.push(['is', ...a]), chain),
    not: (...a: unknown[]) => (call.filters.push(['not', ...a]), chain),
    in: (...a: unknown[]) => (call.filters.push(['in', ...a]), chain),
    gte: (...a: unknown[]) => (call.filters.push(['gte', ...a]), chain),
    lte: (...a: unknown[]) => (call.filters.push(['lte', ...a]), chain),
    order: () => chain,
    select: () => chain,
    single: () => Promise.resolve(next()),
    maybeSingle: () => Promise.resolve(next()),
    then: (resolve: (r: unknown) => unknown) => Promise.resolve(next()).then(resolve),
  }
  return chain
}

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => query(table, 'select', null),
      update: (payload: unknown) => query(table, 'update', payload),
    }),
  },
}))

const { FocusUnavailableError, findOtherTimers, finishWithFocus, getFocusTask, pauseOtherTimers, startFocus, stopFocus } =
  await import('./taskFocus')

const NOW = new Date('2026-12-01T15:00:00Z')
const missingColumn = { data: null, error: { code: 'PGRST204', message: "Could not find the 'focus_started_at' column" } }

beforeEach(() => {
  calls.length = 0
  results = []
})

describe('getFocusTask', () => {
  it('trae la tarea con su tiempo acumulado', async () => {
    results = [{ data: row({ focus_started_at: '2026-12-01T14:50:00Z' }), error: null }]
    const { task, available } = await getFocusTask('t1')
    expect(available).toBe(true)
    expect(task).toMatchObject({ spentSeconds: 600, focusStartedAt: '2026-12-01T14:50:00Z', durationMin: 60 })
  })

  it('sin las columnas de la 0023 avisa que no está disponible', async () => {
    const legacy: Record<string, unknown> = row()
    delete legacy.spent_seconds
    results = [{ data: legacy, error: null }]
    expect((await getFocusTask('t1')).available).toBe(false)
  })

  it('una tarea que no existe (o ajena, por RLS) vuelve vacía', async () => {
    results = [{ data: null, error: null }]
    expect(await getFocusTask('x')).toEqual({ task: null, available: true })
  })
})

describe('guardar el tiempo', () => {
  it('iniciar guarda la hora de inicio', async () => {
    await startFocus('t1', NOW)
    expect(calls[0].payload).toEqual({ focus_started_at: NOW.toISOString() })
  })

  it('pausar suma el intervalo y deja de correr', async () => {
    results = [{ data: row({ focus_started_at: '2026-12-01T14:50:00Z' }), error: null }]
    const { task } = await getFocusTask('t1')
    calls.length = 0
    await stopFocus(task!, NOW, 25)
    expect(calls[0].payload).toEqual({ spent_seconds: 1200, focus_started_at: null })
  })

  it('tachar cierra el intervalo y marca hecha en un solo cambio', async () => {
    results = [{ data: row({ focus_started_at: '2026-12-01T14:55:00Z' }), error: null }]
    const { task } = await getFocusTask('t1')
    calls.length = 0
    await finishWithFocus(task!, NOW, 25)
    expect(calls[0].payload).toEqual({
      spent_seconds: 900,
      focus_started_at: null,
      status: 'done',
      done_at: NOW.toISOString(),
    })
  })

  it('sin la columna lanza un error propio', async () => {
    results = [missingColumn]
    await expect(startFocus('t1', NOW)).rejects.toBeInstanceOf(FocusUnavailableError)
  })
})

describe('un solo cronómetro', () => {
  it('encuentra otra tarea en enfoque y sesiones corriendo', async () => {
    results = [
      { data: [row({ id: 't2', focus_started_at: '2026-12-01T14:00:00Z' })], error: null },
      { data: [{ id: 's1' }], error: null },
    ]
    const others = await findOtherTimers('u', 't1')
    expect(others.tasks.map((t) => t.id)).toEqual(['t2'])
    expect(others.sessionIds).toEqual(['s1'])
    expect(calls[0].filters).toContainEqual(['neq', 'id', 't1'])
    expect(calls[1].filters).toContainEqual(['is', 'paused_at', null])
  })

  it('pausar los otros cierra la tarea y pausa la sesión', async () => {
    results = [{ data: [row({ id: 't2', spent_seconds: 0, focus_started_at: '2026-12-01T14:30:00Z' })], error: null }, { data: [], error: null }]
    const others = await findOtherTimers('u', 't1')
    calls.length = 0
    await pauseOtherTimers({ ...others, sessionIds: ['s1'] }, NOW, 25)
    expect(calls[0]).toMatchObject({ table: 'tasks', payload: { spent_seconds: 1800, focus_started_at: null } })
    expect(calls[1]).toMatchObject({ table: 'sessions', payload: { paused_at: NOW.toISOString() } })
  })
})
