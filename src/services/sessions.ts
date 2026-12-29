import type { Goal, ScheduleBlock, Session, SessionStatus, TargetKind } from '@/lib/types'
import { activeBlocksOf, dueBlocksForDate } from '@/domain/sessions'
import type { SessionSync } from '@/domain/scheduleEdit'
import { supabase } from '@/lib/supabase'
import { shortTime } from '@/domain/timeFormat'
import {
  applySessionEvent,
  isAlreadyDone,
  isSameRun,
  type SessionClock,
  type SessionEvent,
  type SessionOutcome,
} from '@/domain/sessionMachine'
import { isUniqueViolation, UserMessageError } from '@/lib/errors'
import { DEFAULT_FOCUS_MIN } from '@/domain/taskFocus'
import { findOtherTimers, pauseOtherTimers } from '@/services/taskFocus'

interface SessionRow {
  id: string
  goal_id: string
  user_id: string
  schedule_id: string | null
  session_date: string
  target_kind: string
  target_value: number
  unit: string | null
  planned_time: string | null
  started_at: string | null
  ended_at: string | null
  actual_value: number | null
  status: string
  paused_at: string | null
  paused_total_seconds: number | null
  accomplishment: string | null
  created_at: string
}

function mapSession(row: SessionRow): Session {
  return {
    id: row.id,
    goalId: row.goal_id,
    userId: row.user_id,
    scheduleId: row.schedule_id,
    date: row.session_date,
    targetKind: row.target_kind as TargetKind,
    targetValue: row.target_value,
    unit: row.unit,
    // Postgres devuelve "HH:MM:SS"; en la app usamos "HH:MM".
    plannedTime: shortTime(row.planned_time),
    startedAt: row.started_at,
    endedAt: row.ended_at,
    actualValue: row.actual_value,
    status: row.status as SessionStatus,
    pausedAt: row.paused_at,
    pausedTotalSeconds: row.paused_total_seconds ?? 0,
    accomplishment: row.accomplishment ?? null,
    createdAt: row.created_at,
  }
}

export async function listSessionsForDate(userId: string, dateISO: string): Promise<Session[]> {
  const { data, error } = await supabase
    .from('sessions')
    .select('*')
    .eq('user_id', userId)
    .eq('session_date', dateISO)
    .order('planned_time', { ascending: true, nullsFirst: false })
  if (error) throw new Error(error.message)
  return (data as SessionRow[]).map(mapSession)
}

export async function listSessionsInRange(
  userId: string,
  fromISO: string,
  toISO: string,
): Promise<Session[]> {
  const rows: SessionRow[] = []
  // La API corta cada respuesta en PAGE filas sin avisar, y las que faltan son las más recientes.
  for (let page: SessionRow[] | null = null; page === null || page.length === PAGE; ) {
    const { data, error } = await supabase
      .from('sessions')
      .select('*')
      .eq('user_id', userId)
      .gte('session_date', fromISO)
      .lte('session_date', toISO)
      .order('session_date', { ascending: true })
      .order('id', { ascending: true })
      .range(rows.length, rows.length + PAGE - 1)
    if (error) throw new Error(error.message)
    page = data as SessionRow[]
    rows.push(...page)
  }
  return rows.map(mapSession)
}

const PAGE = 1000

/**
 * Genera las sesiones del día desde los bloques de las metas activas. Idempotente:
 * el índice único (schedule_id, session_date) + ignoreDuplicates hace que
 * generaciones concurrentes (StrictMode, multi-pestaña) no dupliquen filas.
 * Devuelve las sesiones del día ya generadas.
 */
export async function generateSessionsForDate(
  userId: string,
  dateISO: string,
  goals: Pick<Goal, 'id' | 'status'>[],
  blocks: ScheduleBlock[],
): Promise<Session[]> {
  const due = dueBlocksForDate(activeBlocksOf(goals, blocks), dateISO)
  if (due.length > 0) {
    const rows = due.map((b) => ({
      goal_id: b.goalId,
      user_id: userId,
      schedule_id: b.id,
      session_date: dateISO,
      target_kind: b.targetKind,
      target_value: b.targetValue,
      unit: b.unit,
      planned_time: b.startTime,
    }))
    const { error } = await supabase
      .from('sessions')
      .upsert(rows, { onConflict: 'schedule_id,session_date', ignoreDuplicates: true })
    if (error) throw new Error(error.message)
  }
  return listSessionsForDate(userId, dateISO)
}

export async function getSession(sessionId: string): Promise<Session | null> {
  const { data, error } = await supabase
    .from('sessions')
    .select('*')
    .eq('id', sessionId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data ? mapSession(data as SessionRow) : null
}

async function patchSession(sessionId: string, patch: Record<string, unknown>): Promise<Session> {
  const { data, error } = await supabase
    .from('sessions')
    .update(patch)
    .eq('id', sessionId)
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  return mapSession(data as SessionRow)
}

/** Mensaje cuando la sesión ya no está en el estado esperado (cambió en otro lado). */
export const SESSION_CHANGED_MESSAGE = 'Esta sesión cambió en otra pantalla. Ya ves cómo quedó.'

/** El evento no aplica a la sesión como está en la base; `current` es esa versión (null = se borró). */
export class SessionChangedError extends UserMessageError {
  constructor(readonly current: Session | null) {
    super(SESSION_CHANGED_MESSAGE)
    this.name = 'SessionChangedError'
  }
}

const COLUMNS = {
  status: 'status',
  startedAt: 'started_at',
  endedAt: 'ended_at',
  pausedAt: 'paused_at',
  pausedTotalSeconds: 'paused_total_seconds',
  actualValue: 'actual_value',
} as const
const CLOCK_FIELDS = Object.keys(COLUMNS) as (keyof typeof COLUMNS)[]

/** El update solo entra si la fila sigue siendo la que se leyó; null = cambió entre medio. */
async function replaceClock(seen: Session, next: SessionClock): Promise<Session | null> {
  const changed = CLOCK_FIELDS.filter((f) => next[f] !== seen[f])
  let query = supabase
    .from('sessions')
    .update(Object.fromEntries(changed.map((f) => [COLUMNS[f], next[f]])))
    .eq('id', seen.id)
  for (const f of CLOCK_FIELDS) {
    // El contador se guarda aparte mientras se cuenta: no decide si es la misma versión.
    if (f === 'actualValue') continue
    query = seen[f] === null ? query.is(COLUMNS[f], null) : query.eq(COLUMNS[f], seen[f])
  }
  const { data, error } = await query.select('*').maybeSingle()
  if (error) throw Object.assign(new Error(error.message), { code: error.code })
  return data ? mapSession(data as SessionRow) : null
}

/**
 * Único camino para cambiar el estado de una sesión. `seen` es lo que la pantalla
 * mostraba: si otra pantalla ya hizo lo mismo se acepta, si solo movió la pausa se
 * recalcula, y si la sesión pasó a otra cosa no se pisa.
 */
async function changeSession(seen: Session, event: SessionEvent): Promise<Session> {
  let current = seen
  for (let attempt = 0; attempt < 3; attempt++) {
    const next = applySessionEvent(current, event)
    const written = next && (await replaceClock(current, next))
    if (written) return written
    const fresh = await getSession(seen.id)
    if (fresh && isAlreadyDone(fresh, event)) return fresh
    if (!fresh || !isSameRun(fresh, seen) || !applySessionEvent(fresh, event)) throw new SessionChangedError(fresh)
    current = fresh
  }
  throw new SessionChangedError(current)
}

/** Con la migración 0024 la base rechaza dos relojes a la vez: se pausa el que se coló y se repite. */
async function runAlone(s: Session, event: SessionEvent): Promise<Session> {
  const pauseOthers = async () =>
    pauseOtherTimers(await findOtherTimers(s.userId, { sessionId: s.id }), event.now, DEFAULT_FOCUS_MIN)
  await pauseOthers()
  try {
    return await changeSession(s, event)
  } catch (err) {
    if (!isUniqueViolation(err)) throw err
    await pauseOthers()
    return changeSession(s, event)
  }
}

/** Arranca el cronómetro (pausando lo demás que esté corriendo). */
export const startSession = (s: Session) => runAlone(s, { type: 'START', now: new Date() })

export const pauseSession = (s: Session) => changeSession(s, { type: 'PAUSE', now: new Date() })

export const resumeSession = (s: Session) => runAlone(s, { type: 'RESUME', now: new Date() })

/** Cierra la sesión con el resultado honesto del usuario. */
export const finishSession = (s: Session, result: { status: SessionOutcome; actualValue: number }) =>
  changeSession(s, { type: 'FINISH', now: new Date(), outcome: result.status, value: result.actualValue })

/** Retoma una sesión cerrada: el rato que estuvo cerrada cuenta como pausa. */
export const continueSession = (s: Session) => runAlone(s, { type: 'CONTINUE', now: new Date() })

/** Deshace un cierre (ej. check rápido por error): vuelve a pendiente. */
export const reopenSession = (s: Session) => changeSession(s, { type: 'REOPEN', now: new Date() })

/** Salta la sesión de un día: queda neutra para la racha (ni suma ni rompe). */
export async function skipSession(s: Session): Promise<Session> {
  try {
    return await changeSession(s, { type: 'SKIP', now: new Date() })
  } catch (err) {
    // Sin la migración 0017 la columna no admite 'skipped' (check_violation).
    if ((err as { code?: string }).code !== '23514') throw err
    throw new UserMessageError('Falta aplicar la migración 0017 para saltar días.')
  }
}

/** Deshace el salto: la sesión vuelve a pendiente. */
export const unskipSession = (s: Session) => changeSession(s, { type: 'UNSKIP', now: new Date() })

/** Guarda el contador de una sesión en curso; si ya se cerró, no pisa el resultado. */
export async function saveSessionCount(sessionId: string, value: number): Promise<void> {
  const { error } = await supabase
    .from('sessions')
    .update({ actual_value: value })
    .eq('id', sessionId)
    .eq('status', 'running')
  if (error) throw new Error(error.message)
}

/** Diario de avances: guarda qué lograste en una sesión (texto corto, opcional). */
export function setSessionAccomplishment(
  sessionId: string,
  accomplishment: string | null,
): Promise<Session> {
  return patchSession(sessionId, { accomplishment })
}

/** Avances registrados de una meta (sesiones con nota), de la más reciente atrás. */
export async function listAccomplishments(goalId: string, limit = 30): Promise<Session[]> {
  const { data, error } = await supabase
    .from('sessions')
    .select('*')
    .eq('goal_id', goalId)
    .not('accomplishment', 'is', null)
    .order('session_date', { ascending: false })
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data as SessionRow[]).map(mapSession)
}

/**
 * Sesiones que quedaron corriendo de días anteriores: se cierran solas como
 * "sin confirmar" para no bloquear el día nuevo (spec 4.2).
 */
export async function closeStaleSessions(userId: string, beforeISO: string): Promise<void> {
  const { data, error } = await supabase
    .from('sessions')
    .select('*')
    .eq('user_id', userId)
    .eq('status', 'running')
    .lt('session_date', beforeISO)
  if (error) throw new Error(error.message)
  const now = new Date()
  await Promise.all((data as SessionRow[]).map((row) => changeSession(mapSession(row), { type: 'EXPIRE', now })))
}

/** Sesión espontánea de hoy ("¿una sesión extra?"). */
export async function createSpontaneousSession(
  userId: string,
  goalId: string,
  dateISO: string,
  target: { targetKind: TargetKind; targetValue: number; unit: string | null; plannedTime?: string | null },
): Promise<Session> {
  const { data, error } = await supabase
    .from('sessions')
    .insert({
      goal_id: goalId,
      user_id: userId,
      schedule_id: null,
      session_date: dateISO,
      target_kind: target.targetKind,
      target_value: target.targetValue,
      unit: target.unit,
      // Con hora en el mismo insert: una sola escritura (antes eran dos).
      planned_time: target.plannedTime ?? null,
    })
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  return mapSession(data as SessionRow)
}

/** Cambia la hora planificada de una sesión ya generada. */
export function setSessionPlannedTime(sessionId: string, time: string | null): Promise<Session> {
  return patchSession(sessionId, { planned_time: time })
}

/** Borra una sesión (para quitar una sesión espontánea agregada desde la agenda). */
export async function deleteSession(sessionId: string): Promise<void> {
  const { error } = await supabase.from('sessions').delete().eq('id', sessionId)
  if (error) throw new Error(error.message)
}

/** Deshacer "Quitar esta sesión": vuelve a insertar la misma fila. */
export async function restoreSession(s: Session): Promise<Session> {
  const { data, error } = await supabase
    .from('sessions')
    .insert({
      id: s.id,
      goal_id: s.goalId,
      user_id: s.userId,
      schedule_id: s.scheduleId,
      session_date: s.date,
      target_kind: s.targetKind,
      target_value: s.targetValue,
      unit: s.unit,
      planned_time: s.plannedTime,
      started_at: s.startedAt,
      ended_at: s.endedAt,
      actual_value: s.actualValue,
      status: s.status,
      paused_at: s.pausedAt,
      paused_total_seconds: s.pausedTotalSeconds,
      accomplishment: s.accomplishment,
      created_at: s.createdAt,
    })
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  return mapSession(data as SessionRow)
}

/** Totales históricos de una meta: sesiones cumplidas y minutos invertidos reales. */
export async function sessionStatsForGoal(
  goalId: string,
): Promise<{ done: number; minutes: number }> {
  const { data, error } = await supabase
    .from('sessions')
    .select('status, target_kind, actual_value')
    .eq('goal_id', goalId)
    .in('status', ['done', 'partial'])
  if (error) throw new Error(error.message)
  const rows = data as { status: string; target_kind: string; actual_value: number | null }[]
  let minutes = 0
  for (const r of rows) if (r.target_kind === 'time') minutes += r.actual_value ?? 0
  return { done: rows.length, minutes }
}

/** Sesiones de una meta desde una fecha (incluida): para sincronizarlas al editar la agenda. */
export async function listGoalSessionsFrom(
  userId: string,
  goalId: string,
  fromISO: string,
): Promise<Session[]> {
  const { data, error } = await supabase
    .from('sessions')
    .select('*')
    .eq('user_id', userId)
    .eq('goal_id', goalId)
    .gte('session_date', fromISO)
  if (error) throw new Error(error.message)
  return (data as SessionRow[]).map(mapSession)
}

/**
 * Aplica la sincronización calculada por domain/scheduleEdit.sessionsToSync.
 * Los filtros de estado se repiten en el servidor: si la sesión arrancó entre
 * la lectura y el guardado, no se borra ni se pisa.
 */
export async function syncScheduledSessions(
  userId: string,
  sync: SessionSync,
): Promise<void> {
  if (sync.deleteIds.length > 0) {
    const { error } = await supabase
      .from('sessions')
      .delete()
      .eq('user_id', userId)
      .in('id', sync.deleteIds)
      .in('status', ['pending', 'skipped'])
    if (error) throw new Error(error.message)
  }
  const results = await Promise.all(
    sync.update.map((u) =>
      supabase
        .from('sessions')
        .update({
          target_kind: u.targetKind,
          target_value: u.targetValue,
          unit: u.unit,
          // Sin cambio de hora del bloque se respeta la hora propia del día.
          ...(u.plannedTime !== undefined ? { planned_time: u.plannedTime } : {}),
        })
        .eq('user_id', userId)
        .eq('id', u.id)
        .eq('status', 'pending'),
    ),
  )
  const failed = results.find((r) => r.error)
  if (failed?.error) throw new Error(failed.error.message)
}
