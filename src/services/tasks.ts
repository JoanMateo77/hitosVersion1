import type { NicheId, Task, TaskSource, TaskStatus } from '@/lib/types'
import { supabase } from '@/lib/supabase'
import { addDays, startOfWeek } from '@/lib/date'
import { readArea, withoutArea } from '@/services/areaColumn'
import { isMissingColumn } from '@/services/postgrestErrors'
import { shortTime } from '@/domain/timeFormat'

export interface TaskRow {
  id: string
  user_id: string
  goal_id: string | null
  title: string
  plan_date: string | null
  source: string
  status: string
  created_at: string
  done_at: string | null
  /** Ausente hasta que se aplique la migración 0022. */
  area?: string | null
  /** Ausentes hasta que se aplique la migración 0023. */
  week_start?: string | null
  start_time?: string | null
  duration_min?: number | null
  due_date?: string | null
  spent_seconds?: number | null
  focus_started_at?: string | null
}

export function mapTask(row: TaskRow): Task {
  return {
    id: row.id,
    userId: row.user_id,
    goalId: row.goal_id,
    title: row.title,
    planDate: row.plan_date,
    weekStart: row.week_start ?? null,
    startTime: shortTime(row.start_time),
    durationMin: row.duration_min ?? null,
    dueDate: row.due_date ?? null,
    spentSeconds: row.spent_seconds ?? 0,
    focusStartedAt: row.focus_started_at ?? null,
    source: row.source as TaskSource,
    status: row.status as TaskStatus,
    createdAt: row.created_at,
    doneAt: row.done_at,
    area: readArea(row.area),
  }
}

/** La base aún no tiene la migración 0023: no se puede guardar una tarea sin día. */
export class WeekTasksUnavailableError extends Error {
  constructor() {
    super('Las tareas de la semana aún no están disponibles.')
    this.name = 'WeekTasksUnavailableError'
  }
}

const COLUMNS_0023 = ['week_start', 'start_time', 'duration_min', 'due_date'] as const

function without0023(row: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...row }
  for (const column of COLUMNS_0023) delete rest[column]
  return rest
}

export async function listTasksForDate(userId: string, dateISO: string): Promise<Task[]> {
  const { data, error } = await supabase
    .from('tasks')
    .select('*')
    .eq('user_id', userId)
    .eq('plan_date', dateISO)
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)
  return (data as TaskRow[]).map(mapTask)
}

/** Tareas con día entre dos fechas, ambas incluidas. */
export async function listTasksInRange(userId: string, fromISO: string, toISO: string): Promise<Task[]> {
  const { data, error } = await supabase
    .from('tasks')
    .select('*')
    .eq('user_id', userId)
    .gte('plan_date', fromISO)
    .lte('plan_date', toISO)
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)
  return (data as TaskRow[]).map(mapTask)
}

export interface WeekTasks {
  tasks: Task[]
  /** false si la base aún no admite tareas sin día (falta la migración 0023). */
  available: boolean
}

/** Todo lo de una semana: lo que tiene día en ella y lo anotado para ella sin día. */
export async function listTasksForWeek(userId: string, weekStart: string): Promise<WeekTasks> {
  const [dated, undated] = await Promise.all([
    listTasksInRange(userId, weekStart, addDays(weekStart, 6)),
    supabase
      .from('tasks')
      .select('*')
      .eq('user_id', userId)
      .is('plan_date', null)
      .eq('week_start', weekStart)
      .order('created_at', { ascending: true }),
  ])
  if (undated.error) {
    if (isMissingColumn(undated.error)) return { tasks: dated, available: false }
    throw new Error(undated.error.message)
  }
  return { tasks: [...dated, ...(undated.data as TaskRow[]).map(mapTask)], available: true }
}

/** Lo que pinta la agenda: las tareas con día del rango y las de su primera semana sin día. */
export async function listTasksForAgenda(userId: string, fromISO: string, toISO: string): Promise<WeekTasks> {
  const [dated, week] = await Promise.all([
    listTasksInRange(userId, fromISO, toISO),
    listTasksForWeek(userId, startOfWeek(fromISO)),
  ])
  const ids = new Set(dated.map((t) => t.id))
  return { tasks: [...dated, ...week.tasks.filter((t) => !t.planDate && !ids.has(t.id))], available: week.available }
}

export interface NewTask {
  title: string
  /** null = tarea de la semana, sin día; exige weekStart. */
  planDate: string | null
  weekStart?: string | null
  startTime?: string | null
  durationMin?: number | null
  dueDate?: string | null
  area?: NicheId | null
}

export async function createTask(userId: string, draft: NewTask): Promise<Task> {
  const insert = (row: Record<string, unknown>) => supabase.from('tasks').insert(row).select('*').single()
  const row: Record<string, unknown> = { user_id: userId, title: draft.title, plan_date: draft.planDate, source: 'user' }
  if (draft.area) row.area = draft.area
  if (!draft.planDate) row.week_start = draft.weekStart
  if (draft.startTime) row.start_time = draft.startTime
  if (draft.durationMin) row.duration_min = draft.durationMin
  if (draft.dueDate) row.due_date = draft.dueDate
  let { data, error } = await insert(row)
  if (error && isMissingColumn(error)) {
    if (!draft.planDate) throw new WeekTasksUnavailableError()
    // La tarea importa más que su tiempo, su plazo o su color: se quita primero lo de la 0023 y luego el área (0022).
    const has0023 = COLUMNS_0023.some((column) => column in row)
    const lean = without0023(row)
    for (const fallback of has0023 ? [lean, withoutArea(lean)] : [withoutArea(lean)]) {
      ;({ data, error } = await insert(fallback))
      if (!error || !isMissingColumn(error)) break
    }
  }
  if (error) throw new Error(error.message)
  return mapTask(data as TaskRow)
}

/** Tarea que agrega el usuario a mano (prioridad #1 del plan del día). */
export function createUserTask(
  userId: string,
  title: string,
  planDate: string,
  area: NicheId | null = null,
): Promise<Task> {
  return createTask(userId, { title, planDate, area })
}

export async function setTaskStatus(taskId: string, status: TaskStatus): Promise<Task> {
  const { data, error } = await supabase
    .from('tasks')
    .update({
      status,
      done_at: status === 'done' ? new Date().toISOString() : null,
    })
    .eq('id', taskId)
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  return mapTask(data as TaskRow)
}

async function updateRow(taskId: string, patch: Record<string, unknown>): Promise<Task> {
  const { data, error } = await supabase.from('tasks').update(patch).eq('id', taskId).select('*').single()
  if (error) throw new Error(error.message)
  return mapTask(data as TaskRow)
}

/** Mueve una tarea a otra fecha; conserva su hora si la tenía. */
export function moveTaskToDate(taskId: string, dateISO: string): Promise<Task> {
  return updateRow(taskId, { plan_date: dateISO })
}

/** Deja la tarea en la semana sin día. La hora se pierde: sin día no tiene sentido. */
export function moveTaskToWeek(taskId: string, weekStart: string): Promise<Task> {
  return updateRow(taskId, { plan_date: null, start_time: null, week_start: weekStart })
}

export async function moveTasksToWeek(taskIds: string[], weekStart: string): Promise<void> {
  if (taskIds.length === 0) return
  const { error } = await supabase
    .from('tasks')
    .update({ plan_date: null, start_time: null, week_start: weekStart })
    .in('id', taskIds)
  if (error) throw new Error(error.message)
}

export interface TaskPatch {
  title?: string
  /** null deja la tarea en la semana sin día: exige weekStart y borra la hora. */
  planDate?: string | null
  weekStart?: string | null
  startTime?: string | null
  durationMin?: number | null
  dueDate?: string | null
  area?: NicheId | null
}

export function updateTask(taskId: string, patch: TaskPatch): Promise<Task> {
  const row: Record<string, unknown> = {}
  if (patch.title !== undefined) row.title = patch.title
  if (patch.planDate !== undefined) row.plan_date = patch.planDate
  if (patch.weekStart !== undefined) row.week_start = patch.weekStart
  if (patch.startTime !== undefined) row.start_time = patch.startTime
  if (patch.planDate === null) row.start_time = null
  if (patch.durationMin !== undefined) row.duration_min = patch.durationMin
  if (patch.dueDate !== undefined) row.due_date = patch.dueDate
  if (patch.area !== undefined) row.area = patch.area
  return updateRow(taskId, row)
}

export function updateTaskTitle(taskId: string, title: string): Promise<Task> {
  return updateRow(taskId, { title })
}

export async function deleteTask(taskId: string): Promise<void> {
  const { error } = await supabase.from('tasks').delete().eq('id', taskId)
  if (error) throw new Error(error.message)
}

/** Deshacer un borrado: vuelve a insertar la misma tarea (mismo id y fechas). */
export async function restoreTask(task: Task): Promise<Task> {
  const row: Record<string, unknown> = {
    id: task.id,
    user_id: task.userId,
    goal_id: task.goalId,
    title: task.title,
    plan_date: task.planDate,
    source: task.source,
    status: task.status,
    created_at: task.createdAt,
    done_at: task.doneAt,
  }
  // Solo las que traen valor: en una base sin las migraciones 0022 y 0023 esas columnas no existen.
  if (task.area) row.area = task.area
  if (task.weekStart) row.week_start = task.weekStart
  if (task.startTime) row.start_time = task.startTime
  if (task.durationMin) row.duration_min = task.durationMin
  if (task.dueDate) row.due_date = task.dueDate
  if (task.spentSeconds) row.spent_seconds = task.spentSeconds
  const { data, error } = await supabase.from('tasks').insert(row).select('*').single()
  if (error) throw new Error(error.message)
  return mapTask(data as TaskRow)
}

/** Fecha (ISO) de la última acción completada por meta. Para alertas de olvido. */
export async function lastDoneByGoal(userId: string): Promise<Map<string, string>> {
  const { data, error } = await supabase
    .from('tasks')
    .select('goal_id, done_at')
    .eq('user_id', userId)
    .eq('status', 'done')
    .not('goal_id', 'is', null)
    .not('done_at', 'is', null)
  if (error) throw new Error(error.message)
  const last = new Map<string, string>()
  for (const row of data as { goal_id: string; done_at: string }[]) {
    const current = last.get(row.goal_id)
    if (!current || row.done_at > current) last.set(row.goal_id, row.done_at)
  }
  return last
}

/** Cuenta acciones completadas de UNA meta en un rango (yyyy-mm-dd inclusive). */
export async function countDoneByGoalInRange(
  userId: string,
  goalId: string,
  fromISO: string,
  toISO: string,
): Promise<number> {
  const { count, error } = await supabase
    .from('tasks')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('goal_id', goalId)
    .eq('status', 'done')
    .gte('plan_date', fromISO)
    .lte('plan_date', toISO)
  if (error) throw new Error(error.message)
  return count ?? 0
}

/** Total de acciones completadas por el usuario. Si pasas `sinceISO`, cuenta
 *  solo desde esa fecha (plan_date inclusive) — útil para "esta semana". */
export async function countDoneTasks(userId: string, sinceISO?: string): Promise<number> {
  let query = supabase
    .from('tasks')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('status', 'done')
  if (sinceISO) query = query.gte('plan_date', sinceISO)
  const { count, error } = await query
  if (error) throw new Error(error.message)
  return count ?? 0
}

/** Fechas (plan_date) en las que el usuario completó ≥1 tarea, desde `sinceISO`.
 *  Sirve para calcular la racha de días activos. */
export async function listActiveDates(userId: string, sinceISO: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('tasks')
    .select('plan_date')
    .eq('user_id', userId)
    .eq('status', 'done')
    .gte('plan_date', sinceISO)
  if (error) throw new Error(error.message)
  const seen = new Set<string>()
  for (const row of data as { plan_date: string }[]) seen.add(row.plan_date)
  return [...seen]
}
