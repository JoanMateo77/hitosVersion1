import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeDb } from '@/test/fakeDb'
import { elapsedSeconds } from '@/domain/sessions'
import type { ScheduleBlock } from '@/lib/types'

const db = createFakeDb()
vi.mock('@/lib/supabase', () => ({ supabase: { from: (table: string) => db.client.from(table) } }))

const {
  closeStaleSessions, continueSession, finishSession, generateSessionsForDate, getSession, listSessionsInRange, pauseSession, reopenSession, resumeSession,
  SessionChangedError, skipSession, startSession,
} = await import('./sessions')

const T0 = Date.UTC(2026, 11, 29, 12)
const minutes = (m: number) => vi.setSystemTime(T0 + m * 60_000)
const stored = (id = 's1') => db.rows('sessions').find((r) => r.id === id)!
const read = async (id = 's1') => (await getSession(id))!

function seed(over: Record<string, unknown> = {}) {
  db.seed('sessions', {
    id: 's1', user_id: 'user-a', goal_id: 'g1', schedule_id: null, session_date: '2026-12-29',
    target_kind: 'time', target_value: 30, unit: null, planned_time: null,
    started_at: null, ended_at: null, paused_at: null, paused_total_seconds: 0,
    actual_value: null, status: 'pending', accomplishment: null, created_at: '2026-12-29T00:00:00Z', ...over,
  })
}

beforeEach(() => {
  db.reset()
  vi.useFakeTimers()
  minutes(0)
})
afterEach(() => vi.useRealTimers())

describe('sesiones: lo trabajado se conserva', () => {
  it('cerrar en pausa no cuenta la pausa como trabajo', async () => {
    seed()
    let s = await startSession(await read())
    minutes(10)
    s = await pauseSession(s)
    minutes(60)
    s = await finishSession(s, { status: 'partial', actualValue: 10 })
    expect(elapsedSeconds(s, new Date())).toBe(600)
    minutes(90)
    s = await continueSession(s)
    expect(elapsedSeconds(s, new Date())).toBe(600)
  })

  it('una sesión olvidada en pausa se cierra con lo que se trabajó', async () => {
    seed({ session_date: '2026-12-28' })
    const running = await startSession(await read())
    minutes(5)
    await pauseSession(running)
    minutes(600)
    await closeStaleSessions('user-a', '2026-12-29')
    const s = await read()
    expect(s.status).toBe('unconfirmed')
    expect(elapsedSeconds(s, new Date())).toBe(300)
  })

  it('continuar una sesión de cantidad conserva el contador', async () => {
    seed({ target_kind: 'count', target_value: 20, unit: 'páginas' })
    let s = await startSession(await read())
    s = await finishSession(s, { status: 'partial', actualValue: 12 })
    expect(await continueSession(s)).toMatchObject({ status: 'running', actualValue: 12 })
  })
})

describe('sesiones: una pantalla vieja no deshace lo hecho en otra', () => {
  it('no vuelve a empezar una sesión ya terminada', async () => {
    seed()
    const old = await read()
    await finishSession(await startSession(old), { status: 'done', actualValue: 30 })
    const before = { ...stored() }
    await expect(startSession(old)).rejects.toBeInstanceOf(SessionChangedError)
    expect(stored()).toEqual(before)
  })

  it('el error trae la sesión como quedó', async () => {
    seed()
    const old = await read()
    await finishSession(await startSession(old), { status: 'done', actualValue: 30 })
    await expect(startSession(old)).rejects.toMatchObject({ current: { status: 'done', actualValue: 30 } })
  })

  it('empezar dos veces no reinicia el reloj', async () => {
    seed()
    const old = await read()
    await startSession(old)
    minutes(8)
    expect((await startSession(old)).startedAt).toBe(new Date(T0).toISOString())
  })

  it('no borra una vuelta nueva al deshacer un cierre anterior', async () => {
    seed()
    const closed = await finishSession(await startSession(await read()), { status: 'partial', actualValue: 5 })
    minutes(10)
    await finishSession(await continueSession(closed), { status: 'done', actualValue: 30 })
    await expect(reopenSession(closed)).rejects.toBeInstanceOf(SessionChangedError)
    expect(stored().status).toBe('done')
  })

  it('termina la sesión aunque otra pantalla la haya pausado entre medio', async () => {
    seed()
    const s = await startSession(await read())
    minutes(10)
    db.beforeNextUpdate(() => Object.assign(stored(), { paused_at: new Date(T0 + 600_000).toISOString() }))
    minutes(15)
    const done = await finishSession(s, { status: 'partial', actualValue: 10 })
    expect(elapsedSeconds(done, new Date())).toBe(600)
  })

  it('repetir un cierre cuya respuesta se perdió no es un error', async () => {
    seed()
    const s = await startSession(await read())
    const result = { status: 'done', actualValue: 30 } as const
    await finishSession(s, result)
    expect((await finishSession(s, result)).status).toBe('done')
  })

  it('no salta una sesión que ya empezó', async () => {
    seed()
    const old = await read()
    await startSession(old)
    await expect(skipSession(old)).rejects.toBeInstanceOf(SessionChangedError)
    expect(stored().status).toBe('running')
  })
})

describe('un solo cronómetro', () => {
  it('empezar o reanudar pausa la otra sesión y cierra el enfoque de una tarea', async () => {
    seed()
    seed({ id: 's2' })
    const s1 = await startSession(await read())
    db.seed('tasks', { id: 't1', user_id: 'user-a', title: 'x', status: 'pending', spent_seconds: 60, focus_started_at: new Date(T0).toISOString() })
    minutes(10)
    await startSession(await read('s2'))
    expect(stored().paused_at).toBe(new Date(T0 + 600_000).toISOString())
    expect(db.rows('tasks')[0]).toMatchObject({ focus_started_at: null, spent_seconds: 660 })
    await resumeSession(s1)
    expect(stored('s2').paused_at).not.toBeNull()
    expect(stored().paused_at).toBeNull()
  })

  it('no pone en pausa una sesión que se cerró mientras empezaba la otra', async () => {
    seed({ status: 'running', started_at: new Date(T0).toISOString() })
    seed({ id: 's2' })
    minutes(5)
    db.beforeNextUpdate(() => Object.assign(stored(), { status: 'done', ended_at: new Date(T0 + 300_000).toISOString() }))
    await startSession(await read('s2'))
    expect(stored()).toMatchObject({ status: 'done', paused_at: null })
  })

  it('si la base ya rechaza dos relojes, vuelve a pausar el otro y reintenta', async () => {
    seed()
    seed({ id: 's2' })
    const s2 = await read('s2')
    // Otro dispositivo empieza s1 después de que aquí se pausó lo que corría.
    let raced = false
    db.unique('sessions', (rows) => rows.filter((r) => r.status === 'running' && r.paused_at === null).length <= 1)
    db.beforeUpdateWhere((patch) => patch.status === 'running' && !raced, () => {
      raced = true
      Object.assign(stored(), { status: 'running', started_at: new Date(T0).toISOString() })
    })
    await startSession(s2)
    expect(stored('s2')).toMatchObject({ status: 'running', paused_at: null })
    expect(stored().paused_at).not.toBeNull()
  })
})

describe('generar las sesiones del día', () => {
  const block = (goalId: string) =>
    ({ id: `b-${goalId}`, goalId, weekday: 1, targetKind: 'time', targetValue: 30, unit: null, startTime: null }) as ScheduleBlock

  it.each(['paused', 'done', 'archived'] as const)('una meta %s no genera', async (status) => {
    const goals = [{ id: 'g1', status: 'active' as const }, { id: 'g2', status }]
    await generateSessionsForDate('user-a', '2026-12-29', goals, [block('g1'), block('g2')])
    expect(db.rows('sessions').map((r) => r.goal_id)).toEqual(['g1'])
  })
})

it('lee el historial completo aunque pase del tope de filas por respuesta', async () => {
  for (let i = 0; i < 2300; i++) seed({ id: `s${i}`, session_date: '2026-12-01' })
  expect(await listSessionsInRange('user-a', '2026-01-01', '2026-12-29')).toHaveLength(2300)
})
