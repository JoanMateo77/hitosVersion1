import { describe, expect, it, vi } from 'vitest'
import type { ModelChain, ModelRequest } from './aiChain'
import { createGoalPlanner } from './goalPlanner'
import { PlannerError } from './plannerError'
import { DAY_NO_CHANGE_REPLY, DAY_REPAIR_NOTE, DAY_SYSTEM } from '../domain/dayPlanAi'
import { COACH_SYSTEM } from '../domain/planningMethod'

const input = { title: 'Correr 10K', typeLabel: 'Salud', weeklyMinutes: 60, currentStages: ['Trotar'] }
// Pide más minutos de los comprometidos: dispara la revisión de realismo.
const greedy = { summary: 'Plan', weeklyMinutes: 500, stages: [] }

function fakeChain(...outcomes: (unknown | Error)[]) {
  const requests: ModelRequest[] = []
  const chain: ModelChain = {
    run: vi.fn(async (req: ModelRequest, parse: (raw: unknown) => unknown) => {
      requests.push(req)
      const next = outcomes.shift()
      if (next instanceof Error) throw next
      return parse(next)
    }) as ModelChain['run'],
  }
  return { chain, requests }
}

describe('createGoalPlanner', () => {
  it('pide la corrección con presupuesto corto y la usa si llega', async () => {
    const { chain, requests } = fakeChain(greedy, { ...greedy, weeklyMinutes: 60 })
    const plan = await createGoalPlanner(chain).plan(input, [])
    expect(plan.weeklyMinutes).toBe(60)
    expect(requests[0].budgetMs).toBeUndefined()
    expect(requests[1].budgetMs).toBe(15_000)
  })

  it('si la corrección cae, conserva el primer plan', async () => {
    const { chain } = fakeChain(greedy, new PlannerError('Ningún modelo respondió'))
    const plan = await createGoalPlanner(chain).plan(input, [])
    expect(plan.weeklyMinutes).toBe(500)
  })

  it('si cae el primer plan, propaga el error', async () => {
    const { chain } = fakeChain(new PlannerError('Ningún modelo respondió'))
    await expect(createGoalPlanner(chain).plan(input, [])).rejects.toThrow(PlannerError)
  })
})

describe('day', () => {
  const ctx = { date: '2026-11-09', now: '08:00', today: true, dayStart: '06:00', dayEnd: '22:00', items: [], goals: [] }

  it('day uses DAY_SYSTEM and the day schema', async () => {
    const { chain, requests } = fakeChain({ reply: 'Listo.', items: [], questions: [], assumptions: [] })
    const r = await createGoalPlanner(chain).day(ctx, [], 'reunión de 9 a 11')
    expect(r.reply).toBe('Listo.')
    expect(requests[0].system).toBe(DAY_SYSTEM)
    expect(requests[0].prompt).toContain('reunión de 9 a 11')
  })

  const empty = { reply: 'Entendido, propongo el almuerzo.', items: [], questions: [], assumptions: ['Supuse 2 h'], wantsChange: true }
  const lunch = { ref: 'new', title: 'Almuerzo', fixed: true, start: '12:00', durationMin: 120, mode: 'routine', untimed: false }
  const quiet = () => {}

  it('asks for one correction when the AI says it changes something and nothing changes', async () => {
    const { chain, requests } = fakeChain(empty, { ...empty, reply: 'Te propongo el almuerzo.', items: [lunch] })
    const r = await createGoalPlanner(chain, quiet).day(ctx, [], 'de 12 a 2 almuerzo')
    expect(requests).toHaveLength(2)
    expect(requests[1].prompt).toContain(DAY_REPAIR_NOTE)
    expect(r.items.map((i) => i.title)).toEqual(['Almuerzo'])
  })

  it('says it could not apply the change when the correction does not change anything either', async () => {
    const { chain } = fakeChain(empty, empty)
    const r = await createGoalPlanner(chain, quiet).day(ctx, [], 'de 12 a 2 almuerzo')
    expect(r.reply).toBe(DAY_NO_CHANGE_REPLY)
    expect(r.assumptions).toEqual([])
  })

  it('says it could not apply the change when the correction fails', async () => {
    const { chain } = fakeChain(empty, new PlannerError('Ningún modelo respondió'))
    expect((await createGoalPlanner(chain, quiet).day(ctx, [], 'de 12 a 2 almuerzo')).reply).toBe(DAY_NO_CHANGE_REPLY)
  })

  it('keeps the answer of a turn that only asks something', async () => {
    const { chain, requests } = fakeChain({ ...empty, reply: 'El gimnasio queda a las 8:00 pm.', wantsChange: false })
    const r = await createGoalPlanner(chain, quiet).day(ctx, [], 'dónde queda el gimnasio')
    expect(requests).toHaveLength(1)
    expect(r.reply).toBe('El gimnasio queda a las 8:00 pm.')
  })

  it('chat still uses COACH_SYSTEM', async () => {
    const { chain, requests } = fakeChain({ reply: 'Hola', proposalSummary: '', changes: [], progress: '' })
    await createGoalPlanner(chain).chat({ ...input, stages: [] }, [], 'hola', [])
    expect(requests[0].system).toBe(COACH_SYSTEM)
  })
})
