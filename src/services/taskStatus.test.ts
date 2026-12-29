import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OFFLINE } from '@/test/fakeDb'
import { createUserTask, deleteTask, lastDoneByGoal, listTasksForDate, restoreTask } from './tasks'
import { setTaskStatus } from './taskFocus'

const db = await vi.hoisted(async () => (await import('@/test/fakeDb')).createFakeDb())
vi.mock('@/lib/supabase', () => ({ supabase: db.client }))

beforeEach(() => db.reset())

describe('tachar y borrar tareas', () => {
  it('tachar guarda cuándo se hizo y destachar lo borra', async () => {
    const task = await createUserTask('u', 'Pagar arriendo', '2026-12-01')
    expect((await setTaskStatus(task.id, 'done')).doneAt).not.toBeNull()
    expect(await setTaskStatus(task.id, 'pending')).toMatchObject({ status: 'pending', doneAt: null })
  })

  it.each(['done', 'postponed'] as const)('pasar a %s cierra el cronómetro aunque lo haya iniciado otra pantalla', async (status) => {
    const task = await createUserTask('u', 'Informe', '2026-12-01')
    const started = new Date(Date.now() - 10 * 60_000).toISOString()
    Object.assign(db.rows('tasks')[0], { spent_seconds: 60, focus_started_at: started })
    const saved = await setTaskStatus(task.id, status)
    expect(saved).toMatchObject({ status, focusStartedAt: null })
    expect(saved.spentSeconds).toBeGreaterThanOrEqual(660)
  })

  it('deshacer dos veces un borrado no es un error', async () => {
    const task = await createUserTask('u', 'uno', '2026-12-01')
    await deleteTask(task.id)
    await restoreTask(task)
    await expect(restoreTask(task)).resolves.toMatchObject({ id: task.id })
    expect(db.rows('tasks')).toHaveLength(1)
  })

  it('la última acción de una meta sale aunque haya más de 1000 hechas', async () => {
    const done = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 3_600_000).toISOString()
    db.seed('tasks', ...Array.from({ length: 1100 }, (_, i) => ({ id: `t${i}`, user_id: 'u', goal_id: 'g', status: 'done', done_at: done(i) })))
    expect((await lastDoneByGoal('u')).get('g')).toBe(done(1099))
  })

  it('borrar quita solo esa tarea', async () => {
    const first = await createUserTask('u', 'uno', '2026-12-01')
    await createUserTask('u', 'dos', '2026-12-01')
    await deleteTask(first.id)
    expect((await listTasksForDate('u', '2026-12-01')).map((t) => t.title)).toEqual(['dos'])
  })

  it('sin red, ni el día sale vacío ni tachar parece guardado', async () => {
    const task = await createUserTask('u', 'uno', '2026-12-01')
    db.fail(OFFLINE)
    await expect(listTasksForDate('u', '2026-12-01')).rejects.toThrow()
    await expect(setTaskStatus(task.id, 'done')).rejects.toThrow()
    await expect(deleteTask(task.id)).rejects.toThrow()
  })
})
