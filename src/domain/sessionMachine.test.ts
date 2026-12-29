import { describe, expect } from 'vitest'
import { gen, property } from '@anomaly/tear/pbt'
import { propTest } from '@anomaly/tear/pbt/vitest'
import { elapsedSeconds } from '@/domain/sessions'
import { applySessionEvent, isAlreadyDone, type SessionClock, type SessionEvent } from '@/domain/sessionMachine'
import type { Session } from '@/lib/types'

const T0 = Date.UTC(2026, 11, 29, 12)
const at = (s: number) => new Date(T0 + s * 1000)

const PENDING: SessionClock = {
  status: 'pending',
  targetKind: 'time',
  startedAt: null,
  endedAt: null,
  pausedAt: null,
  pausedTotalSeconds: 0,
  actualValue: null,
}

const step = gen.record({
  type: gen.constantFrom(
    'START', 'PAUSE', 'RESUME', 'FINISH', 'CONTINUE', 'REOPEN', 'SKIP', 'UNSKIP', 'EXPIRE',
  ),
  wait: gen.int({ min: 0, max: 900 }),
  outcome: gen.constantFrom('done', 'partial', 'missed'),
  value: gen.int({ min: 0, max: 30 }),
})
interface Step { type: string; wait: number; outcome: string; value: number }
const eventOf = (s: Step, now: Date) =>
  (s.type === 'FINISH' ? { type: 'FINISH', now, outcome: s.outcome, value: s.value } : { type: s.type, now }) as SessionEvent

const worked = (c: SessionClock, now: Date) => elapsedSeconds(c as Session, now)
/** Milisegundos sueltos: los redondeos se acumulan si cada pausa redondea por su lado. */
const wait = (s: number) => s * 1000 + (s % 7) * 137

describe('sessionMachine', () => {
  propTest(
    'pausar, reanudar, cerrar y continuar nunca cambian lo trabajado',
    property(gen.array(step, { minLength: 1, maxLength: 25 }), gen.constantFrom('time', 'count'), (steps, kind) => {
      let clock: SessionClock = { ...PENDING, targetKind: kind as 'time' | 'count' }
      let now = T0
      for (const s of steps as Step[]) {
        now += wait(s.wait)
        const next = applySessionEvent(clock, eventOf(s, new Date(now)))
        if (!next) continue
        if (['PAUSE', 'RESUME', 'FINISH', 'CONTINUE', 'EXPIRE'].includes(s.type)) {
          expect(worked(next, new Date(now))).toBe(worked(clock, new Date(now)))
        } else {
          expect(worked(next, new Date(now))).toBe(0)
        }
        clock = next
      }
    }),
  )

  propTest(
    'cada estado trae exactamente las marcas de tiempo que le corresponden',
    property(gen.array(step, { minLength: 1, maxLength: 25 }), (steps) => {
      let clock = PENDING
      let now = T0
      for (const s of steps as Step[]) {
        now += wait(s.wait)
        clock = applySessionEvent(clock, eventOf(s, new Date(now))) ?? clock
        const closed = ['done', 'partial', 'missed', 'unconfirmed'].includes(clock.status)
        expect(clock.endedAt !== null).toBe(closed)
        if (clock.pausedAt !== null) expect(clock.status).toBe('running')
        if (clock.status === 'running') expect(clock.startedAt).not.toBeNull()
        if (clock.status === 'pending' || clock.status === 'skipped') expect(clock).toEqual({ ...PENDING, status: clock.status })
        expect(clock.pausedTotalSeconds).toBeGreaterThanOrEqual(0)
      }
    }),
  )

  propTest(
    'repetir un evento que ya se aplicó se reconoce y no vuelve a cambiar nada',
    property(gen.array(step, { minLength: 1, maxLength: 12 }), (steps) => {
      let clock = PENDING
      let now = T0
      for (const s of steps as Step[]) {
        now += wait(s.wait)
        const event = eventOf(s, new Date(now))
        const next = applySessionEvent(clock, event)
        if (!next) continue
        expect(applySessionEvent(next, event)).toBeNull()
        expect(isAlreadyDone(next, event)).toBe(true)
        clock = next
      }
    }),
  )

  propTest(
    'un reloj atrasado de otro dispositivo no deja pausas negativas',
    property(gen.int({ min: 0, max: 600 }), gen.int({ min: 0, max: 1200 }), (ran, behind) => {
      const running = applySessionEvent(PENDING, { type: 'START', now: at(0) })!
      const paused = applySessionEvent(running, { type: 'PAUSE', now: at(ran) })!
      const resumed = applySessionEvent(paused, { type: 'RESUME', now: at(ran - behind) })!
      expect(resumed.pausedTotalSeconds).toBeGreaterThanOrEqual(0)
    }),
  )
})
