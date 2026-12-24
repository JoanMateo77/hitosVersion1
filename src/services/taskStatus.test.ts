import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OFFLINE } from '@/test/fakeDb'
import { createUserTask, deleteTask, listTasksForDate, setTaskStatus } from './tasks'

const db = await vi.hoisted(async () => (await import('@/test/fakeDb')).createFakeDb())
vi.mock('@/lib/supabase', () => ({ supabase: db.client }))

beforeEach(() => db.reset())

describe('tachar y borrar tareas', () => {
  it('tachar guarda cuándo se hizo y destachar lo borra', async () => {
    const task = await createUserTask('u', 'Pagar arriendo', '2026-12-01')
    expect((await setTaskStatus(task.id, 'done')).doneAt).not.toBeNull()
    expect(await setTaskStatus(task.id, 'pending')).toMatchObject({ status: 'pending', doneAt: null })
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
