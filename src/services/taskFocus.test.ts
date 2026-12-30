import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeDb } from '@/test/fakeDb'

const db = createFakeDb()
vi.mock('@/lib/supabase', () => ({ supabase: { from: (table: string) => db.client.from(table) } }))

const { FocusUnavailableError, findOtherTimers, finishWithFocus, getFocusTask, pauseOtherTimers, startFocus, stopFocus } =
  await import('./taskFocus')

const NOW = new Date('2026-12-01T15:00:00Z')
const ago = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString()
const seed = (over: Record<string, unknown> = {}) =>
  db.seed('tasks', {
    id: 't1', user_id: 'user-a', goal_id: null, title: 'Enviar informe', plan_date: '2026-12-01', source: 'user',
    status: 'pending', created_at: '2026-11-30T12:00:00Z', done_at: null, week_start: null, start_time: null,
    duration_min: 60, due_date: null, spent_seconds: 600, focus_started_at: null, ...over,
  })
const stored = (id = 't1') => db.rows('tasks').find((r) => r.id === id)!
const read = async (id = 't1') => (await getFocusTask(id)).task!

beforeEach(() => db.reset())

describe('getFocusTask', () => {
  it('trae la tarea con su tiempo acumulado', async () => {
    seed({ focus_started_at: ago(10) })
    const { task, available } = await getFocusTask('t1')
    expect(available).toBe(true)
    expect(task).toMatchObject({ spentSeconds: 600, focusStartedAt: ago(10), durationMin: 60 })
  })

  it('sin las columnas de la 0023 avisa que no está disponible', async () => {
    seed()
    delete stored().spent_seconds
    expect((await getFocusTask('t1')).available).toBe(false)
  })

  it('una tarea que no existe (o ajena, por RLS) vuelve vacía', async () => {
    expect(await getFocusTask('x')).toEqual({ task: null, available: true })
  })
})

describe('guardar el tiempo', () => {
  it('iniciar guarda la hora de inicio', async () => {
    seed()
    await startFocus(await read(), NOW)
    expect(stored().focus_started_at).toBe(NOW.toISOString())
  })

  it('pausar suma el intervalo y deja de correr', async () => {
    seed({ focus_started_at: ago(10) })
    await stopFocus(await read(), NOW, 25)
    expect(stored()).toMatchObject({ spent_seconds: 1200, focus_started_at: null })
  })

  it('tachar cierra el intervalo y marca hecha', async () => {
    seed({ focus_started_at: ago(5) })
    await finishWithFocus(await read(), NOW, 25)
    expect(stored()).toMatchObject({ spent_seconds: 900, focus_started_at: null, status: 'done', done_at: NOW.toISOString() })
  })

  it('sin la columna lanza un error propio', async () => {
    seed()
    const task = await read()
    db.fail({ code: 'PGRST204', message: "Could not find the 'focus_started_at' column" })
    await expect(startFocus(task, NOW)).rejects.toBeInstanceOf(FocusUnavailableError)
  })
})

describe('la misma tarea en dos pantallas', () => {
  it('empezar de nuevo no pierde lo que ya corría', async () => {
    seed()
    const old = await read()
    stored().focus_started_at = ago(20)
    expect((await startFocus(old, NOW)).focusStartedAt).toBe(ago(20))
  })

  it('una tarea que se tachó en otra pantalla no vuelve a correr', async () => {
    seed()
    const shown = await read()
    Object.assign(stored(), { status: 'done', done_at: ago(1) })
    expect(await startFocus(shown, NOW)).toMatchObject({ status: 'done', focusStartedAt: null })
    expect(stored().focus_started_at).toBeNull()
  })

  it('pausar dos veces suma el intervalo una sola vez', async () => {
    seed({ focus_started_at: ago(10) })
    const old = await read()
    await stopFocus(old, NOW, 25)
    const again = await stopFocus(old, new Date(NOW.getTime() + 600_000), 25)
    expect(again.spentSeconds).toBe(1200)
    expect(stored().spent_seconds).toBe(1200)
  })

  it('pausar cierra el intervalo que corre en la base, no el que recordaba la pantalla', async () => {
    seed({ focus_started_at: ago(30) })
    const old = await read()
    Object.assign(stored(), { spent_seconds: 1500, focus_started_at: ago(5) })
    expect((await stopFocus(old, NOW, 25)).spentSeconds).toBe(1800)
  })

  it('tachar una tarea ya tachada conserva su tiempo y su hora', async () => {
    seed({ focus_started_at: ago(10) })
    const old = await read()
    Object.assign(stored(), { status: 'done', done_at: ago(2), spent_seconds: 1080, focus_started_at: null })
    await finishWithFocus(old, NOW, 25)
    expect(stored()).toMatchObject({ spent_seconds: 1080, done_at: ago(2) })
  })
})

describe('un solo cronómetro', () => {
  beforeEach(() => {
    seed()
    seed({ id: 't2', spent_seconds: 0, focus_started_at: ago(30) })
    db.seed('sessions',
      { id: 's1', user_id: 'user-a', status: 'running', paused_at: null },
      { id: 's2', user_id: 'user-a', status: 'running', paused_at: ago(3) })
  })

  it('encuentra otra tarea en enfoque y las sesiones sin pausa', async () => {
    const others = await findOtherTimers('user-a', { taskId: 't1' })
    expect(others.tasks.map((t) => t.id)).toEqual(['t2'])
    expect(others.sessionIds).toEqual(['s1'])
  })

  it('no se cuenta a sí mismo', async () => {
    const forTask = await findOtherTimers('user-a', { taskId: 't2' })
    const forSession = await findOtherTimers('user-a', { sessionId: 's1' })
    expect(forTask.tasks).toEqual([])
    expect(forSession.sessionIds).toEqual([])
  })

  it('pausar los otros cierra la tarea y pausa la sesión', async () => {
    await pauseOtherTimers(await findOtherTimers('user-a', { taskId: 't1' }), NOW, 25)
    expect(stored('t2')).toMatchObject({ spent_seconds: 1800, focus_started_at: null })
    expect(db.rows('sessions').map((r) => r.paused_at)).toEqual([NOW.toISOString(), ago(3)])
  })
})
