import type { CalendarEvent, Habit, HabitCheck, NicheId, Session, Task } from '@/lib/types'
import { eventSpan, rangeLabel, sessionSpan } from '@/domain/agenda'
import { timeToMinutes } from '@/domain/clock'
import { frameForStreak } from '@/domain/frames'
import { looseArea } from '@/domain/looseArea'
import { dueState, taskMeta } from '@/domain/weekTasks'
import { habitDoneCount, habitTarget, nextSlot } from '@/domain/habits'
import { elapsedSeconds, formatClock } from '@/domain/sessions'
import { formatTime12, parseISO } from '@/lib/date'

/**
 * Pantalla Hoy (rediseño 2026-09): helpers de dominio puros para la cabecera,
 * el héroe "Tu siguiente paso" y la lista "Más tarde hoy". Sin I/O ni React;
 * reutiliza los helpers ya existentes de agenda/habits/sessions/frames.
 */

/** Saludo según la hora del día (0-23). */
export function greeting(hour: number): string {
  if (hour < 12) return 'Buenos días'
  if (hour < 19) return 'Buenas tardes'
  return 'Buenas noches'
}

/** Primera palabra de un valor: recorta espacios y toma hasta el primer espacio interno. */
function firstWord(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  return trimmed.split(/\s+/)[0]
}

/** Capitaliza: primera letra mayúscula, resto minúsculas. */
function capitalize(word: string): string {
  if (word === '') return ''
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
}

/** Parte local del email (antes de @) capitalizada hasta el primer separador o dígito. */
function nameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? ''
  const cut = local.split(/[._\-+0-9]/)[0] ?? ''
  return capitalize(cut)
}

/**
 * Nombre para mostrar en la cabecera: primera palabra de full_name o name si
 * hay uno no vacío; si no, la parte local del email (hasta el primer
 * separador o dígito), capitalizada. '' si nada sirve.
 */
export function displayNameFrom(
  meta: { full_name?: unknown; name?: unknown } | null | undefined,
  email: string,
): string {
  const fromMeta = firstWord(meta?.full_name) ?? firstWord(meta?.name)
  if (fromMeta) return fromMeta
  return nameFromEmail(email)
}

const HEADER_DATE = new Intl.DateTimeFormat('es', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})

/** "Lunes, 21 de septiembre": capitaliza el día de la semana y le pone coma detrás. */
export function formatHeaderDate(dateISO: string): string {
  const parts = HEADER_DATE.formatToParts(parseISO(dateISO))
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? ''
  const day = parts.find((p) => p.type === 'day')?.value ?? ''
  const month = parts.find((p) => p.type === 'month')?.value ?? ''
  return `${capitalize(weekday)}, ${day} de ${month}`
}

/** Etiquetas cortas de área para la cabecera del héroe (4.4). */
export const SHORT_NICHE_LABELS: Record<NicheId, string> = {
  salud: 'Salud',
  finanzas: 'Finanzas',
  carrera: 'Trabajo',
  aprendizaje: 'Aprendizaje',
  relaciones: 'Relaciones',
  creatividad: 'Crear',
  bienestar: 'Bienestar',
  otra: 'Otra',
}

/** Reloj grande del héroe: "h:mm" si el transcurrido llega a la hora, si no "m:ss". */
export function formatElapsed(seconds: number): string {
  if (seconds >= 3600) {
    const h = Math.floor(seconds / 3600)
    const m = Math.floor((seconds % 3600) / 60)
    return `${h}:${String(m).padStart(2, '0')}`
  }
  return formatClock(seconds)
}

/** "150 min -> '2 h 30'", "120 min -> '2 h'", "45 min -> '45 min'". */
function humanMinutes(totalMin: number): string {
  if (totalMin >= 60) {
    const h = Math.floor(totalMin / 60)
    const m = totalMin % 60
    return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')}`
  }
  return `${totalMin} min`
}

/** Objetivo comprometido en texto humano: "25 min", "2 h 30", "10 páginas". */
export function formatCommitted(s: Pick<Session, 'targetKind' | 'targetValue' | 'unit'>): string {
  if (s.targetKind === 'time') return humanMinutes(s.targetValue)
  return `${s.targetValue} ${s.unit ?? ''}`.trim()
}

/** Línea de progreso del héroe: "Llevas X de Y comprometidas/objetivo". */
export function progressLine(s: Session, now: Date): string {
  if (s.targetKind === 'time') {
    const elapsedMin = Math.floor(elapsedSeconds(s, now) / 60)
    const elapsedHuman = elapsedMin === 0 ? '0 min' : humanMinutes(elapsedMin)
    return `Llevas ${elapsedHuman} de ${formatCommitted(s)} comprometidas`
  }
  return `Llevas ${s.actualValue ?? 0} de ${s.targetValue} ${s.unit ?? ''}`.trim()
}

/** La sesión pendiente de hora más temprana; sin hora quedan después, en el orden dado. */
export function nextPendingSession(sessions: Session[]): Session | null {
  const pending = sessions.filter((s) => s.status === 'pending')
  if (pending.length === 0) return null
  let best: Session | null = null
  for (const s of pending) {
    if (best === null) {
      best = s
      continue
    }
    if (s.plannedTime === null) continue
    if (best.plannedTime === null || s.plannedTime < best.plannedTime) best = s
  }
  return best
}

/** Etiqueta del marco por racha, o "Sin marco" si aún no se gana ninguno. */
export function frameCaption(streak: number): string {
  const frame = frameForStreak(streak)
  if (frame) return frame.label
  return 'Sin marco'
}

export type LaterItemKind = 'session' | 'habit' | 'task' | 'event'

export interface LaterItem {
  kind: LaterItemKind
  id: string
  title: string
  subtitle: string
  startMin: number | null
  done: boolean
  /** Color de una tarea o evento suelto (nunca 'otra'); sesiones y hábitos traen el suyo. */
  area?: NicheId
  /** Tarea cuyo plazo es hoy o ya pasó. */
  urgent?: boolean
  /** Sesión cerrada con "hoy no pude": resuelta, pero no hecha. */
  missed?: boolean
  /** Sigue pendiente y su hora ya pasó. */
  late?: boolean
}

/** Margen para lo que tiene hora pero no duración: a las 9:05, lo de las 9:00 no está atrasado. */
const LATE_GRACE_MIN = 30

const KIND_ORDER: Record<LaterItemKind, number> = { session: 0, habit: 1, event: 2, task: 3 }

/**
 * Ítems de "Más tarde hoy": sesiones (sin la del héroe ni las en curso/sin
 * confirmar), hábitos que tocan hoy (ya filtrados por el llamador con
 * habitsDueOn), tareas propias del usuario y eventos. Orden: hora ascendente,
 * sin hora al final; empate por tipo (sesión, hábito, evento, tarea) y luego
 * por orden de entrada.
 */
interface LaterTodayInput {
  sessions: { session: Session; goalTitle: string }[]
  habits: Habit[]
  habitChecks: HabitCheck[]
  tasks: Task[]
  events: CalendarEvent[]
  today: string
  /** Minuto actual del día; sin él nada se considera atrasado. */
  nowMin?: number
  excludeSessionId?: string | null
}

/** Un ítem y el minuto en que termina (null = no se sabe). */
type Timed = { item: LaterItem; endMin: number | null }

const endOf = (time: string | null): number | null => (time ? timeToMinutes(time) : null)

function withLate({ item, endMin }: Timed, nowMin: number | undefined): LaterItem {
  if (nowMin === undefined || item.done || item.startMin === null) return item
  return (endMin ?? item.startMin + LATE_GRACE_MIN) <= nowMin ? { ...item, late: true } : item
}

function sessionItem({ session, goalTitle }: { session: Session; goalTitle: string }): Timed {
  const span = sessionSpan(session.plannedTime, session.targetKind, session.targetValue)
  const missed = session.status === 'missed'
  const when = span.start ? rangeLabel(span.start, span.end) : formatCommitted(session)
  const item: LaterItem = {
    kind: 'session',
    id: session.id,
    title: `Sesión · ${goalTitle}`,
    subtitle: missed ? 'No pude' : when,
    startMin: session.plannedTime ? timeToMinutes(session.plannedTime) : null,
    done: session.status === 'done' || session.status === 'partial' || missed,
    ...(missed ? { missed } : {}),
  }
  return { item, endMin: endOf(span.end) }
}

/** Subtítulo y hora de un hábito: el próximo turno si es de varias veces al día. */
function habitTiming(h: Habit, checks: HabitCheck[], today: string, doneCount: number, target: number, nowMin?: number) {
  if (target > 1) {
    const next = nextSlot(h, checks, today)
    const nextTime = next === null ? null : (h.times?.[next] ?? null)
    const startMin = nextTime ? timeToMinutes(nextTime) : null
    const upcoming = startMin === null || nowMin === undefined || startMin > nowMin
    const prefix = nextTime ? `${upcoming ? 'próxima ' : ''}${formatTime12(nextTime)} · ` : ''
    return { subtitle: `${prefix}${doneCount} de ${target}`, startMin }
  }
  const soloTime = h.times?.[0] ?? null
  return { subtitle: soloTime ? formatTime12(soloTime) : 'Sin hora', startMin: soloTime ? timeToMinutes(soloTime) : null }
}

function habitItem(h: Habit, checks: HabitCheck[], today: string, nowMin?: number): Timed {
  const target = habitTarget(h)
  const doneCount = habitDoneCount(checks, h.id, today)
  const timing = habitTiming(h, checks, today, doneCount, target, nowMin)
  return { item: { kind: 'habit', id: h.id, title: h.title, ...timing, done: doneCount >= target }, endMin: null }
}

function eventItem(e: CalendarEvent): Timed {
  const span = eventSpan(e)
  const item: LaterItem = {
    kind: 'event',
    id: e.id,
    title: e.title,
    subtitle: span.start ? rangeLabel(span.start, span.end) : 'Todo el día',
    startMin: span.start ? timeToMinutes(span.start) : null,
    done: Boolean(e.doneAt),
    area: looseArea(e.title, e.area),
  }
  return { item, endMin: endOf(span.end) }
}

function taskItem(t: Task, today: string): Timed {
  const startMin = t.startTime ? timeToMinutes(t.startTime) : null
  const item: LaterItem = {
    kind: 'task',
    id: t.id,
    title: t.title,
    subtitle: taskMeta(t, today),
    startMin,
    done: t.status === 'done',
    area: looseArea(t.title, t.area),
    urgent: ['today', 'overdue'].includes(dueState(t, today)),
  }
  return { item, endMin: startMin !== null && t.durationMin !== null ? startMin + t.durationMin : null }
}

/** Hora ascendente, sin hora al final; empate por tipo y luego por orden de entrada. */
function compareLater(a: { item: LaterItem; index: number }, b: { item: LaterItem; index: number }): number {
  const am = a.item.startMin
  const bm = b.item.startMin
  if (am !== null && bm !== null && am !== bm) return am - bm
  if (am !== null && bm === null) return -1
  if (am === null && bm !== null) return 1
  return KIND_ORDER[a.item.kind] - KIND_ORDER[b.item.kind] || a.index - b.index
}

export function laterTodayItems(input: LaterTodayInput): LaterItem[] {
  const sessions = input.sessions
    .filter(({ session }) => session.id !== input.excludeSessionId)
    .filter(({ session }) => session.status !== 'running' && session.status !== 'unconfirmed')
    .map(sessionItem)
  const habits = input.habits.map((h) => habitItem(h, input.habitChecks, input.today, input.nowMin))
  const tasks = input.tasks
    .filter((t) => t.source === 'user' && t.status !== 'postponed')
    .map((t) => taskItem(t, input.today))
  const events = input.events.map(eventItem)
  return [...sessions, ...habits, ...tasks, ...events]
    .map((timed, index) => ({ item: withLate(timed, input.nowMin), index }))
    .sort(compareLater)
    .map(({ item }) => item)
}
