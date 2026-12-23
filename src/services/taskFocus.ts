import type { Task } from '@/lib/types'
import { supabase } from '@/lib/supabase'
import { startOfWeek, todayISO } from '@/lib/date'
import { closedSpent } from '@/domain/taskFocus'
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

async function patchTask(taskId: string, patch: Record<string, unknown>): Promise<Task> {
  const { data, error } = await supabase.from('tasks').update(patch).eq('id', taskId).select('*').single()
  if (error) {
    if (isMissingColumn(error)) throw new FocusUnavailableError()
    throw new Error(error.message)
  }
  return toTask(data as Row)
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

/** Un solo cronómetro a la vez: lo que corre además de esta tarea. */
export async function findOtherTimers(userId: string, taskId: string): Promise<OtherTimers> {
  const [tasks, sessions] = await Promise.all([
    supabase.from('tasks').select('*').eq('user_id', userId).not('focus_started_at', 'is', null).neq('id', taskId),
    supabase.from('sessions').select('id').eq('user_id', userId).eq('status', 'running').is('paused_at', null),
  ])
  if (tasks.error && !isMissingColumn(tasks.error)) throw new Error(tasks.error.message)
  if (sessions.error) throw new Error(sessions.error.message)
  return {
    tasks: tasks.error ? [] : ((tasks.data ?? []) as Row[]).map(toTask),
    sessionIds: ((sessions.data ?? []) as { id: string }[]).map((s) => s.id),
  }
}

export async function pauseOtherTimers(others: OtherTimers, now: Date, focusMinutes: number): Promise<void> {
  await Promise.all(others.tasks.map((t) => stopFocus(t, now, focusMinutes)))
  if (others.sessionIds.length === 0) return
  const { error } = await supabase
    .from('sessions')
    .update({ paused_at: now.toISOString() })
    .in('id', others.sessionIds)
    .is('paused_at', null)
  if (error) throw new Error(error.message)
}

export function startFocus(taskId: string, now: Date): Promise<Task> {
  return patchTask(taskId, { focus_started_at: now.toISOString() })
}

/** Cierra el intervalo abierto: suma a spent_seconds y deja de correr. */
export function stopFocus(task: Task, now: Date, focusMinutes: number): Promise<Task> {
  return patchTask(task.id, { spent_seconds: closedSpent(task, now, focusMinutes), focus_started_at: null })
}

/** Tachar desde el enfoque: cierra el intervalo y marca hecha en un solo cambio. */
export function finishWithFocus(task: Task, now: Date, focusMinutes: number): Promise<Task> {
  return patchTask(task.id, {
    spent_seconds: closedSpent(task, now, focusMinutes),
    focus_started_at: null,
    status: 'done',
    done_at: now.toISOString(),
  })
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
