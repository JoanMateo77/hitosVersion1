import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeDb } from '@/test/fakeDb'

const db = createFakeDb()
vi.mock('@/lib/supabase', () => ({ supabase: { from: (table: string) => db.client.from(table) } }))
const { createGoal } = await import('./goals')

const ID = '11111111-1111-4111-8111-111111111111'
const input = {
  id: ID, title: 'Correr 10K', why: null, targetDate: null, area: 'salud' as const, successCriteria: null, templateKey: 'personalizada',
}

beforeEach(() => db.reset())

describe('crear una meta', () => {
  it('repetir un alta cuya respuesta se perdió deja una sola meta, con lo último escrito', async () => {
    await createGoal('user-a', input)
    const again = await createGoal('user-a', { ...input, title: 'Correr 21K' })
    expect(again.title).toBe('Correr 21K')
    expect(db.rows('goals').map((g) => g.title)).toEqual(['Correr 21K'])
  })
})
