import { afterEach, beforeEach, describe, expect, vi } from 'vitest'
import { gen, property } from '@anomaly/tear/pbt'
import { propTest } from '@anomaly/tear/pbt/vitest'
import { createFakeDb } from '@/test/fakeDb'
import { elapsedSeconds } from '@/domain/sessions'
import { isUniqueViolation } from '@/lib/errors'
import type { Session } from '@/lib/types'

/**
 * El protocolo de spec/session_clock.spock y spec/single_timer.spock, contra el servicio real:
 * dos pantallas que actúan sobre lo que leyeron en algún momento, a veces a la vez.
 */
const db = createFakeDb()
vi.mock('@/lib/supabase', () => ({ supabase: { from: (table: string) => db.client.from(table) } }))
const sessions = await import('./sessions')

const T0 = Date.UTC(2026, 11, 29, 12)
const IDS = ['s1', 's2'] as const
const ACTIONS = {
  start: sessions.startSession,
  pause: sessions.pauseSession,
  resume: sessions.resumeSession,
  finish: (s: Session) => sessions.finishSession(s, { status: 'partial', actualValue: 7 }),
  keepGoing: sessions.continueSession,
  reopen: sessions.reopenSession,
}
type Action = keyof typeof ACTIONS
interface Step { screen: number; id: 's1' | 's2'; action: Action | 'read'; wait: number; together: boolean; lag: number }

const step = gen.record({
  screen: gen.int({ min: 0, max: 1 }),
  id: gen.constantFrom(...IDS),
  action: gen.constantFrom('read', ...(Object.keys(ACTIONS) as Action[])),
  wait: gen.int({ min: 0, max: 90 }),
  /** Sale a la vez que el paso siguiente, sin esperar respuesta. */
  together: gen.bool(),
  /** Cuánto tarda en salir: cambia en qué punto se cruza con las demás. */
  lag: gen.int({ min: 0, max: 12 }),
})

const row = (id: string) => ({
  id, user_id: 'user-a', goal_id: 'g1', schedule_id: null, session_date: '2026-12-29', target_kind: 'time',
  target_value: 30, unit: null, planned_time: null, started_at: null, ended_at: null, paused_at: null,
  paused_total_seconds: 0, actual_value: null, status: 'pending', accomplishment: null, created_at: '2026-12-29T00:00:00Z',
})
const running = () => db.rows('sessions').filter((r) => r.status === 'running' && r.paused_at === null)

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('dos pantallas sobre las mismas sesiones', () => {
  propTest(
    'el reloj dice lo trabajado, nada cerrado se mueve sin haberlo visto y solo corre uno',
    { maxRuns: 1000 },
    property(gen.record({ indexed: gen.bool(), steps: gen.array(step, { minLength: 2, maxLength: 18 }) }), async (raw) => {
      const { indexed, steps } = raw as unknown as { indexed: boolean; steps: Step[] }
      db.reset()
      // Sin el índice de la migración 0024 dos arranques a la vez dejan dos relojes: ahí solo se prueba en fila.
      const alone = (rows: Record<string, unknown>[]) => rows.filter((r) => r.status === 'running' && r.paused_at === null).length <= 1
      const work = { s1: 0, s2: 0 }
      db.unique('sessions', (rows) => {
        // Se mira en cada escritura: entre dos pasos a la vez puede reabrirse y volver a empezar.
        for (const r of rows) if (r.status === 'pending') work[r.id as 's1'] = 0
        return !indexed || alone(rows)
      })
      db.seed('sessions', row('s1'), row('s2'))
      let now = T0
      vi.setSystemTime(now)
      const read = async (id: string) => (await sessions.getSession(id))!
      const fresh = async () => ({ s1: await read('s1'), s2: await read('s2') })
      const seen = [await fresh(), await fresh()]

      async function run(s: Step, atOnce: number) {
        const shown = seen[s.screen][s.id]
        for (let i = 0; i < s.lag; i++) await Promise.resolve()
        if (s.action === 'read') {
          seen[s.screen][s.id] = await read(s.id)
          return
        }
        try {
          seen[s.screen][s.id] = await ACTIONS[s.action](shown)
        } catch (err) {
          // Con tres a la vez la base puede rechazar a una (three_screens_may_reject en el modelo).
          if (atOnce > 2 && isUniqueViolation(err)) seen[s.screen][s.id] = await read(s.id)
          else if (err instanceof sessions.SessionChangedError) seen[s.screen][s.id] = err.current!
          else throw err
        }
      }

      for (let i = 0; i < steps.length; i++) {
        // El trabajo real lo cuenta la prueba, segundo a segundo, mirando qué corre en la base.
        now += steps[i].wait * 1000
        vi.setSystemTime(now)
        for (const r of running()) work[r.id as 's1'] += steps[i].wait

        const batch = [steps[i]]
        while (indexed && steps[i].together && i + 1 < steps.length) batch.push(steps[++i])
        const before = await fresh()
        const views = structuredClone(seen)
        await Promise.all(batch.map((s) => run(s, batch.length)))
        const after = await fresh()

        expect(running().length).toBeLessThanOrEqual(1)
        for (const id of IDS) {
          expect(elapsedSeconds(after[id], new Date(now))).toBe(work[id])
          if (before[id].status === 'partial' && after[id].endedAt !== before[id].endedAt) {
            const seenBy = (s: Step) => s.id === id && s.action !== 'read' && views[s.screen][id].endedAt === before[id].endedAt
            expect(batch.some(seenBy)).toBe(true)
          }
        }
      }
    }),
  )
})
