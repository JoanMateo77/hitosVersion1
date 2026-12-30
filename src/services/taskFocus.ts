import type { Task, TaskStatus } from '@/lib/types'
import { supabase } from '@/lib/supabase'
import { startOfWeek, todayISO } from '@/lib/date'
import { closedSpent, DEFAULT_FOCUS_MIN } from '@/domain/taskFocus'
import { UserMessageError } from '@/lib/errors'
import { isMissingColumn } from '@/services/postgrestErrors'
import { listTasksForWeek, mapTask, type TaskRow } from '@/services/tasks'

/** La base aún no tiene la migración 0023: no hay dónde guardar el tiempo de enfoque. */
export class FocusUnavailableError extends Error {
  constructor() {
    super('El enfoque estará disponible cuando se actualice la base de datos.')
    this.name = 'FocusUnavailableError'
  }
}

type Row = Record<string, unknown> & { id: string }

function toTask(row: Row): Task {
  return mapTask(row as unknown as TaskRow)
}

export interface FocusTaskResult {
  task: Task | null
  /** false si la fila no trae las columnas de enfoque (falta la migración 0023). */
  available: boolean
}

export async function getFocusTask(taskId: string): Promise<FocusTaskResult> {
  const { data, error } = await supabase.from('tasks').select('*').eq('id', taskId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return { task: null, available: true }
  return { task: toTask(data as Row), available: 'spent_seconds' in (data as Row) }
}

export interface OtherTimers {
  tasks: Task[]
  /** Sesiones de meta con el reloj corriendo (sin pausa). */
  sessionIds: string[]
}

/** Un solo cronómetro a la vez: lo que corre además de esta tarea o sesión. */
export async function findOtherTimers(
  userId: string,
  self: { taskId?: string; sessionId?: string },
): Promise<OtherTimers> {
  const [tasks, sessions] = await Promise.all([
    supabase.from('tasks').select('*').eq('user_id', userId).not('focus_started_at', 'is', null),
    supabase.from('sessions').select('id').eq('user_id', userId).eq('status', 'running').is('paused_at', null),
  ])
  if (tasks.error && !isMissingColumn(tasks.error)) throw new Error(tasks.error.message)
  if (sessions.error) throw new Error(sessions.error.message)
  return {
    tasks: tasks.error ? [] : ((tasks.data ?? []) as Row[]).map(toTask).filter((t) => t.id !== self.taskId),
    sessionIds: ((sessions.data ?? []) as { id: string }[]).map((s) => s.id).filter((id) => id !== self.sessionId),
  }
}

export async function pauseOtherTimers(others: OtherTimers, now: Date, focusMinutes: number): Promise<void> {
  await Promise.all(others.tasks.map((t) => stopFocus(t, now, focusMinutes)))
  if (others.sessionIds.length === 0) return
  const { error } = await supabase
    .from('sessions')
    .update({ paused_at: now.toISOString() })
    .in('id', others.sessionIds)
    // Pudo cerrarse desde que se leyó: una sesión cerrada no se pausa.
    .eq('status', 'running')
    .is('paused_at', null)
  if (error) throw new Error(error.message)
}

/**
 * Cambia el reloj de la tarea solo si sigue como se leyó; si otra pantalla lo movió, se
 * recalcula con lo que hay en la base. `change` devuelve null cuando ya no hay nada que hacer.
 */
async function changeClock(
  seen: Task,
  change: (task: Task) => Record<string, unknown> | null,
): Promise<Task> {
  let current = seen
  for (let attempt = 0; attempt < 3; attempt++) {
    const patch = change(current)
    if (!patch) return current
    const update = supabase
      .from('tasks')
      .update(patch)
      .eq('id', current.id)
      .eq('spent_seconds', current.spentSeconds)
      .eq('status', current.status)
    const { data, error } = await (current.focusStartedAt === null
      ? update.is('focus_started_at', null)
      : update.eq('focus_started_at', current.focusStartedAt)
    ).select('*').maybeSingle()
    if (error) {
      if (isMissingColumn(error)) throw new FocusUnavailableError()
      throw new Error(error.message)
    }
    if (data) return toTask(data as Row)
    const { task } = await getFocusTask(seen.id)
    if (!task) throw new UserMessageError('Esta tarea se eliminó en otra pantalla.')
    current = task
  }
  throw new UserMessageError('Esta tarea está cambiando en otra pantalla. Inténtalo de nuevo.')
}

export function startFocus(task: Task, now: Date): Promise<Task> {
  return changeClock(task, (t) => (t.focusStartedAt || t.status === 'done' ? null : { focus_started_at: now.toISOString() }))
}

/** Cierra el intervalo abierto: suma a spent_seconds y deja de correr. */
export function stopFocus(task: Task, now: Date, focusMinutes: number): Promise<Task> {
  return changeClock(task, (t) =>
    t.focusStartedAt ? { spent_seconds: closedSpent(t, now, focusMinutes), focus_started_at: null } : null,
  )
}

/** Tachar desde el enfoque: cierra el intervalo y marca hecha en un solo cambio. */
export function finishWithFocus(task: Task, now: Date, focusMinutes: number): Promise<Task> {
  return changeClock(task, (t) =>
    t.status === 'done'
      ? null
      : {
          spent_seconds: closedSpent(t, now, focusMinutes),
          focus_started_at: null,
          status: 'done',
          done_at: now.toISOString(),
        },
  )
}

/** Tachar, destachar o posponer. Lo que deja de estar pendiente no sigue contando tiempo. */
export async function setTaskStatus(taskId: string, status: TaskStatus): Promise<Task> {
  const now = new Date()
  const { data, error } = await supabase
    .from('tasks')
    .update({ status, done_at: status === 'done' ? now.toISOString() : null })
    .eq('id', taskId)
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  const task = toTask(data as Row)
  return status === 'pending' ? task : stopFocus(task, now, DEFAULT_FOCUS_MIN)
}

/** Para "Tiempo en tareas": lo hecho desde `sinceISO` y todo lo de la semana en curso. */
export async function listTasksForStats(userId: string, sinceISO: string): Promise<Task[]> {
  const [doneRes, week] = await Promise.all([
    supabase
      .from('tasks')
      .select('*')
      .eq('user_id', userId)
      .eq('status', 'done')
      .gte('done_at', sinceISO)
      .order('done_at', { ascending: true }),
    listTasksForWeek(userId, startOfWeek(todayISO())),
  ])
  if (doneRes.error) throw new Error(doneRes.error.message)
  const byId = new Map<string, Task>(((doneRes.data ?? []) as Row[]).map((r) => [r.id, toTask(r)]))
  for (const t of week.tasks) byId.set(t.id, t)
  return [...byId.values()]
}
