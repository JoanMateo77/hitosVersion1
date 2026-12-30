/**
 * Handler de POST /api/plan-meta con firma Web (Request → Response). Lo monta
 * la función de Vercel (api/plan-meta.ts) y, en local, el middleware de Vite.
 * Las dependencias entran por parámetro para poder testearlo sin red.
 *
 * Acciones: "questions" (qué falta saber) · "plan" (camino con respuestas) ·
 * "refine" (pulir un plan con un pedido en lenguaje natural) · "chat" (un turno
 * de conversación con propuesta de cambios) · "criteria" (cómo saber que se logró) ·
 * "type" (qué tipo de meta es, según el título) · "day" (organizar la agenda
 * de un día a partir de texto libre; no necesita una meta) · "week" (repartir
 * entre los días que quedan las tareas de la semana sin día).
 */
import { parseGoalPlan, type GoalPlanInput, type QuestionAnswer } from '../domain/goalPlan.js'
import { readHistory, readStages, type ChatContext, type ChatTurn } from '../domain/coachChat.js'
import { DAY_MAX_ITEMS, DAY_MAX_WEEK_TASKS, DAY_MESSAGE_MAX, MAX_ID, readDate, readDayItem, type DayAiContext, type WeekTaskContext } from '../domain/dayPlanAi.js'
import { DAY_AREAS, type DayArea } from '../domain/dayPlan.js'
import { WEEK_MAX_DAYS, WEEK_MAX_TASKS, WEEK_MESSAGE_MAX, type WeekPlanContext, type WeekPlanDay } from '../domain/weekPlan.js'
import { isRecord, readTime } from '../domain/aiJson.js'
import { DAY_DEFAULTS, type DayItem } from '../domain/dayPlan.js'
import { PlannerError } from './plannerError.js'
import type { GoalPlanner } from './goalPlanner.js'
import type { MemoryTake, QuotaRefund } from './quotaStore.js'

/**
 * Cada acción cuenta (preguntas, plan, pulidos, mensajes de chat). Generoso a
 * propósito en la etapa de pruebas; se ajusta con AI_DAILY_LIMIT.
 */
export const DAILY_LIMIT = 100

const COACH_ACTIONS = ['questions', 'plan', 'refine', 'chat', 'criteria', 'type'] as const
type CoachAction = (typeof COACH_ACTIONS)[number]
const isCoachAction = (v: unknown): v is CoachAction => COACH_ACTIONS.includes(v as CoachAction)

/** Un pedido real (un día lleno con su conversación) queda muy por debajo. */
export const MAX_BODY_CHARS = 200_000
/** El asistente hace unas pocas preguntas; más que esto no viene de la app. */
export const MAX_ANSWERS = 20

export interface PlanMetaDeps {
  /** Devuelve el id del usuario dueño del token, o null si no es válido. */
  verifyUser(accessToken: string): Promise<string | null>
  planner: GoalPlanner | null
  /**
   * Registra un uso. null = el usuario superó el límite diario; si no, una
   * función que devuelve ESE uso (mismo día) cuando la IA no pudo responder.
   */
  takeQuota(userId: string, accessToken: string): QuotaRefund | null | Promise<QuotaRefund | null>
  /** Memoria de comportamiento en frases legibles ([] si no hay o falla). */
  loadSignals(userId: string, accessToken: string): Promise<string[]>
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

const str = (v: unknown) => (typeof v === 'string' ? v : null)

function readAnswers(value: unknown): QuestionAnswer[] {
  if (!Array.isArray(value)) return []
  return value
    .map((a) => (a != null && typeof a === 'object' ? (a as Record<string, unknown>) : null))
    .filter((a): a is Record<string, unknown> => a !== null)
    .map((a) => ({ question: str(a.question) ?? '', answer: str(a.answer) ?? '' }))
    .filter((a) => a.question && a.answer)
    .slice(0, MAX_ANSWERS)
}

function readInput(b: Record<string, unknown>): GoalPlanInput | null {
  const title = str(b.title)
  if (!title || title.trim().length === 0) return null
  return {
    title,
    typeLabel: str(b.typeLabel) ?? '',
    area: str(b.area),
    why: str(b.why),
    targetDate: str(b.targetDate),
    weeklyMinutes: typeof b.weeklyMinutes === 'number' && b.weeklyMinutes > 0 ? b.weeklyMinutes : null,
    answers: readAnswers(b.answers),
    currentStages: Array.isArray(b.currentStages)
      ? b.currentStages.filter((t): t is string => typeof t === 'string')
      : [],
  }
}

/** Contexto de chat/criterio: la meta y sus etapas tal como las ve la persona. */
function readChatContext(b: Record<string, unknown>, input: GoalPlanInput): ChatContext {
  const stages = readStages(b.stages)
  return {
    ...input,
    stages: stages.length > 0 ? stages : readStages(input.currentStages),
    successCriteria: str(b.successCriteria),
    weekProgress: str(b.weekProgress),
    // Solo cambia el prompt y si se acepta la nota: registrar el avance lo
    // hace luego la persona con su sesión (RLS), no este servidor.
    canLogProgress: b.canLogProgress === true,
    designing: b.designing === true,
  }
}

/** Lo que ya hay en el día más el borrador: existentes y nuevos, con margen. */
const DAY_MAX_CONTEXT_ITEMS = 60

/** Tareas de la semana que manda el cliente, recortadas y con forma válida. */
export function readWeekTasks(v: unknown, max = DAY_MAX_WEEK_TASKS): WeekTaskContext[] {
  if (!Array.isArray(v)) return []
  return v
    .filter(isRecord)
    .filter((t) => typeof t.id === 'string' && t.id.trim() && typeof t.title === 'string' && t.title.trim())
    .slice(0, max)
    .map((t) => ({
      id: (t.id as string).slice(0, MAX_ID),
      title: (t.title as string).replace(/\s+/g, ' ').trim().slice(0, 120),
      durationMin:
        typeof t.durationMin === 'number' && Number.isFinite(t.durationMin) && t.durationMin >= 5 && t.durationMin <= 600
          ? Math.round(t.durationMin)
          : null,
      area: DAY_AREAS.includes(t.area as DayArea) ? (t.area as DayArea) : null,
      due: readDate(t.due),
    }))
}

/** Pedido de la acción "day", ya validado. */
interface DayRequest {
  action: 'day'
  ctx: DayAiContext
  history: ChatTurn[]
  message: string
}

/** null si el pedido de agenda no es válido. */
function readDayRequest(b: Record<string, unknown>): DayRequest | null {
  const date = readDate(b.date)
  const now = str(b.now)
  const message = str(b.message)?.trim() ?? ''
  if (!date || !readTime(now) || !now) return null
  if (!message || message.length > DAY_MESSAGE_MAX) return null
  const goals = (Array.isArray(b.goals) ? b.goals : [])
    .map((g) => (g != null && typeof g === 'object' ? (g as Record<string, unknown>) : null))
    .filter((g): g is Record<string, unknown> => g !== null && typeof g.id === 'string' && typeof g.title === 'string')
    .map((g) => ({ id: (g.id as string).slice(0, MAX_ID), title: (g.title as string).slice(0, 120) }))
    .slice(0, 20)
  const goalIds = new Set(goals.map((g) => g.id))
  const read = (Array.isArray(b.items) ? b.items : [])
    .map(readDayItem)
    .filter((i): i is DayItem => i !== null)
    .slice(0, DAY_MAX_CONTEXT_ITEMS + DAY_MAX_ITEMS)
  // Solo metas activas recibidas.
  const items = read.map((i) => ({ ...i, goalId: i.goalId && goalIds.has(i.goalId) ? i.goalId : null }))
  return {
    action: 'day',
    ctx: {
      date,
      now,
      today: b.today === true,
      dayStart: readTime(b.dayStart) ?? DAY_DEFAULTS.dayStart,
      dayEnd: readTime(b.dayEnd) ?? DAY_DEFAULTS.dayEnd,
      items,
      goals,
      week: readWeekTasks(b.week),
    },
    history: readHistory(b.history, DAY_MESSAGE_MAX),
    message,
  }
}

interface WeekRequest {
  action: 'week'
  ctx: WeekPlanContext
}

/** null si el pedido de reparto no es válido: sin tareas o sin días no hay nada que proponer. */
export function readWeekRequest(b: Record<string, unknown>): WeekRequest | null {
  const today = readDate(b.today)
  const message = str(b.message)?.trim() ?? ''
  if (!today || message.length > WEEK_MESSAGE_MAX) return null
  const seen = new Set<string>()
  const days: WeekPlanDay[] = (Array.isArray(b.days) ? b.days : [])
    .filter(isRecord)
    .map((d) => ({ date: readDate(d.date), freeMin: d.freeMin, placed: d.placed }))
    .filter((d): d is { date: string; freeMin: unknown; placed: unknown } => d.date !== null && d.date >= today && !seen.has(d.date) && Boolean(seen.add(d.date)))
    .slice(0, WEEK_MAX_DAYS)
    .map((d) => ({
      date: d.date,
      freeMin: typeof d.freeMin === 'number' && Number.isFinite(d.freeMin) ? Math.min(1440, Math.max(0, Math.round(d.freeMin))) : 0,
      placed: (Array.isArray(d.placed) ? d.placed : [])
        .filter((t): t is string => typeof t === 'string')
        .map((t) => t.replace(/\s+/g, ' ').trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, 20),
    }))
  const tasks = readWeekTasks(b.tasks, WEEK_MAX_TASKS)
  if (days.length === 0 || tasks.length === 0) return null
  return { action: 'week', ctx: { today, days, tasks, message } }
}

/** Pedido ya validado: la acción y los datos que necesita. */
interface CoachRequest {
  action: CoachAction
  input: GoalPlanInput
  body: Record<string, unknown>
  currentPlan: ReturnType<typeof parseGoalPlan>
  instruction: string
  message: string
}

async function readBody(request: Request): Promise<Record<string, unknown> | 'too_large' | null> {
  try {
    const text = await request.text()
    if (text.length > MAX_BODY_CHARS) return 'too_large'
    const parsed: unknown = JSON.parse(text)
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

/** null si el pedido no es válido para su acción. */
function readCoachRequest(body: Record<string, unknown>): CoachRequest | null {
  const input = readInput(body)
  // Sin acción = "plan"; una acción que no es texto no es válida (nada de "[object Object]").
  const action = body.action === undefined ? 'plan' : body.action
  if (!input || !isCoachAction(action)) return null
  // Un plan a pulir puede tener 0 sugerencias ("tu camino está completo").
  const currentPlan = action === 'refine' ? parseGoalPlan(body.plan, 0) : null
  const instruction = str(body.instruction)?.trim() ?? ''
  const message = str(body.message)?.trim() ?? ''
  if (action === 'refine' && (!currentPlan || !instruction)) return null
  if (action === 'chat' && !message) return null
  return { action, input, body, currentPlan, instruction, message }
}

async function runAction(req: CoachRequest, planner: GoalPlanner, signals: () => Promise<string[]>): Promise<unknown> {
  const { action, input, body } = req
  // El tipo solo depende del título: no hace falta la memoria de comportamiento.
  if (action === 'type') return { type: await planner.goalType(input.title, input.why ?? null) }
  const lines = await signals()
  if (action === 'questions') return { questions: await planner.questions(input, lines), signals: lines }
  if (action === 'chat') {
    const reply = await planner.chat(readChatContext(body, input), readHistory(body.history), req.message, lines)
    return { ...reply, signals: lines }
  }
  if (action === 'criteria') {
    return { options: await planner.criteria(readChatContext(body, input), str(body.hint) ?? '', lines), signals: lines }
  }
  const plan =
    action === 'refine' && req.currentPlan
      ? await planner.refine(input, req.currentPlan, req.instruction, lines)
      : await planner.plan(input, lines)
  return { plan, signals: lines }
}

function readRequest(body: Record<string, unknown>): DayRequest | WeekRequest | CoachRequest | null {
  if (body.action === 'day') return readDayRequest(body)
  if (body.action === 'week') return readWeekRequest(body)
  return readCoachRequest(body)
}

export async function handlePlanMeta(request: Request, deps: PlanMetaDeps): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: { code: 'method_not_allowed' } })
  const planner = deps.planner
  if (!planner) return json(503, { error: { code: 'ai_not_configured' } })

  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  const userId = token ? await deps.verifyUser(token) : null
  if (!userId) return json(401, { error: { code: 'unauthenticated' } })

  const body = await readBody(request)
  if (body === 'too_large') return json(413, { error: { code: 'body_too_large' } })
  const req = body && readRequest(body)
  if (!req) return json(400, { error: { code: 'invalid_body' } })

  const refundQuota = await deps.takeQuota(userId, token)
  if (!refundQuota) return json(429, { error: { code: 'daily_limit' } })

  try {
    if (req.action === 'week') return json(200, await planner.week(req.ctx))
    if (req.action === 'day') {
      // La agenda no usa la memoria de comportamiento de metas.
      return json(200, await planner.day(req.ctx, req.history, req.message))
    }
    return json(200, await runAction(req, planner, () => deps.loadSignals(userId, token)))
  } catch (err) {
    console.error('[plan-meta] fallo del planner:', err instanceof Error ? err.message : 'desconocido')
    // Se espera: en serverless lo pendiente tras responder puede no correr. Lo que un
    // modelo respondió ya se pagó: devolverlo dejaría repetir gratis un pedido que nunca sirve.
    if (!(err instanceof PlannerError && err.answered)) await refundQuota()
    return json(502, { error: { code: 'ai_unavailable' } })
  }
}

/**
 * Devoluciones máximas por usuario y día. Sin tope, cuando la cadena entera
 * falla alguien podría reintentar sin fin a costa de la cuota gratuita de los
 * proveedores, que es compartida por todos.
 */
export const MAX_DAILY_REFUNDS = 10

/**
 * Límite diario EN MEMORIA: vale por instancia. En producción manda la tabla
 * `ai_usage` (quotaStore.ts); este queda de respaldo si la base no responde.
 */
export function createMemoryQuota(limit = DAILY_LIMIT, now = () => new Date(), maxRefunds = MAX_DAILY_REFUNDS): MemoryTake {
  const used = new Map<string, number>()
  const refunded = new Map<string, number>()
  return (userId: string): (() => void) | null => {
    // La clave se fija al cobrar: una devolución tras medianoche vuelve al día cobrado.
    const key = `${now().toISOString().slice(0, 10)}:${userId}`
    const count = used.get(key) ?? 0
    if (count >= limit) return null
    used.set(key, count + 1)
    let done = false
    return () => {
      const refunds = refunded.get(key) ?? 0
      if (done || refunds >= maxRefunds) return
      done = true
      refunded.set(key, refunds + 1)
      used.set(key, Math.max(0, (used.get(key) ?? 0) - 1))
    }
  }
}

/** Sin este registro, una caída de Auth se ve igual que un token inválido. */
function logVerifyFailure(reason: string) {
  console.error('[plan-meta] no se pudo verificar la sesión:', reason)
}

/** Valida el access token contra Supabase Auth y devuelve el id del usuario. */
export function createSupabaseVerifier(supabaseUrl: string, anonKey: string) {
  return async (accessToken: string): Promise<string | null> => {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(5_000),
    }).catch((err: unknown) => {
      logVerifyFailure(err instanceof Error ? err.message : 'desconocido')
      return null
    })
    if (res && res.status >= 500) logVerifyFailure(`HTTP ${res.status}`)
    if (!res?.ok) return null
    const user = (await res.json()) as { id?: unknown }
    return typeof user.id === 'string' ? user.id : null
  }
}
