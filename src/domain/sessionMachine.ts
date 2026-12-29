import { createFSM } from 'xstate/fsm'
import type { Session, SessionStatus } from '@/lib/types'
import { elapsedSeconds } from '@/domain/sessions'

/** Lo que cambia en el ciclo de vida de una sesión; el resto de la fila no participa. */
export type SessionClock = Pick<
  Session,
  'status' | 'targetKind' | 'startedAt' | 'endedAt' | 'pausedAt' | 'pausedTotalSeconds' | 'actualValue'
>

export type SessionOutcome = Extract<SessionStatus, 'done' | 'partial' | 'missed'>

type Moment<T extends string> = { type: T; now: Date }
export type SessionEvent =
  | Moment<'START' | 'PAUSE' | 'RESUME' | 'CONTINUE' | 'REOPEN' | 'SKIP' | 'UNSKIP' | 'EXPIRE'>
  | { type: 'FINISH'; now: Date; outcome: SessionOutcome; value: number }

type Context = SessionClock & Record<string, unknown>
type Args<E = SessionEvent> = { context: Context; event: E }

const NOT_STARTED = { startedAt: null, endedAt: null, pausedAt: null, pausedTotalSeconds: 0, actualValue: null }

/**
 * Pausa total que deja lo trabajado como estaba si el reloj sigue desde `now`.
 * Es la única cuenta de pausas: pausar, cerrar y continuar no pueden sumar ni restar trabajo.
 */
function pausesUntil(clock: SessionClock, now: Date): number {
  if (!clock.startedAt) return 0
  const wall = Math.floor((now.getTime() - new Date(clock.startedAt).getTime()) / 1000)
  return Math.max(0, wall - elapsedSeconds(clock, now))
}

const start = ({ event }: Args) =>
  ({ target: 'running', context: { ...NOT_STARTED, startedAt: event.now.toISOString() } }) as const

const close = ({ context, event }: Args) => ({
  endedAt: event.now.toISOString(),
  pausedAt: null,
  pausedTotalSeconds: pausesUntil(context, event.now),
})

const finish = ({ context, event }: Args<Extract<SessionEvent, { type: 'FINISH' }>>) => ({
  target: event.outcome,
  // Lo que ya estaba cerrado sin confirmar conserva la hora a la que se cerró.
  context: { ...(context.endedAt ? {} : close({ context, event })), actualValue: event.value },
})

const continueClosed = ({ context, event }: Args) =>
  context.startedAt
    ? ({
        target: 'running',
        context: {
          endedAt: null,
          pausedTotalSeconds: pausesUntil(context, event.now),
          // El tiempo sale del reloj; el contador es lo único que recuerda lo hecho.
          actualValue: context.targetKind === 'count' ? context.actualValue : null,
        },
      } as const)
    : start({ context, event })

const reopen = { target: 'pending', context: NOT_STARTED } as const
const closedState = { on: { CONTINUE: continueClosed, REOPEN: reopen } }

/** Ciclo de vida de una sesión. Un evento que no aparece en un estado no existe para ese estado. */
export const sessionMachine = createFSM<Context, SessionEvent>({
  id: 'session',
  initial: 'pending',
  context: { ...NOT_STARTED, status: 'pending', targetKind: 'time' },
  states: {
    pending: { on: { START: start, FINISH: finish, SKIP: { target: 'skipped' } } },
    running: {
      on: {
        PAUSE: ({ context, event }: Args) =>
          context.pausedAt ? undefined : { context: { pausedAt: event.now.toISOString() } },
        RESUME: ({ context, event }: Args) =>
          context.pausedAt
            ? { context: { pausedAt: null, pausedTotalSeconds: pausesUntil(context, event.now) } }
            : undefined,
        FINISH: finish,
        EXPIRE: (args: Args) => ({ target: 'unconfirmed', context: close(args) }),
      },
    },
    unconfirmed: { on: { FINISH: finish } },
    done: closedState,
    partial: closedState,
    missed: closedState,
    skipped: { on: { UNSKIP: { target: 'pending' } } },
  },
})

/** El siguiente estado, o null si ese evento no se permite desde el actual. */
export function applySessionEvent(clock: SessionClock, event: SessionEvent): SessionClock | null {
  const { status, targetKind, startedAt, endedAt, pausedAt, pausedTotalSeconds, actualValue } = clock
  const context = { status, targetKind, startedAt, endedAt, pausedAt, pausedTotalSeconds, actualValue }
  const before = { ...sessionMachine.initialState, value: status, context }
  const [after] = sessionMachine.transition(before, event)
  return after === before ? null : { ...after.context, status: after.value as SessionStatus }
}

/** ¿La sesión ya está como la dejaría el evento? (respuesta perdida, doble toque, otra pantalla) */
export function isAlreadyDone(clock: SessionClock, event: SessionEvent): boolean {
  switch (event.type) {
    case 'START':
    case 'CONTINUE':
      return clock.status === 'running'
    case 'PAUSE':
      return clock.status === 'running' && clock.pausedAt !== null
    case 'RESUME':
      return clock.status === 'running' && clock.pausedAt === null
    case 'FINISH':
      return clock.status === event.outcome && clock.actualValue === event.value
    case 'REOPEN':
    case 'UNSKIP':
      return clock.status === 'pending'
    case 'SKIP':
      return clock.status === 'skipped'
    case 'EXPIRE':
      return clock.status === 'unconfirmed'
  }
}

/** ¿Es la misma vuelta de la sesión? Solo cambió, si acaso, la pausa o el contador. */
export function isSameRun(a: SessionClock, b: SessionClock): boolean {
  return a.status === b.status && a.startedAt === b.startedAt && a.endedAt === b.endedAt
}
