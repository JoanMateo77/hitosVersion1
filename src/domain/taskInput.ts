import { addDays, formatWeekday, parseISO, startOfWeek } from '@/lib/date'
import { formatDuration } from '@/domain/timeFormat'

/**
 * Captura por texto: "Renovar el SOAT 30 min jueves" → título, duración y plazo.
 * Solo reconoce lo inequívoco; lo demás queda en el título.
 */

export type TaskTokenKind = 'duration' | 'due'

export interface TaskToken {
  kind: TaskTokenKind
  /** Lo que se muestra en la ficha: "30 min", "jueves". */
  label: string
}

export interface ParsedTaskInput {
  title: string
  durationMin: number | null
  dueDate: string | null
  tokens: TaskToken[]
}

const MIN_DURATION = 5
const MAX_DURATION = 600

// Sin \b: no reconoce letras con tilde como parte de una palabra.
const BEFORE = String.raw`(?<![\p{L}\d])`
const AFTER = String.raw`(?![\p{L}\d])`

const HOURS = String.raw`(\d{1,2}(?:[.,]5)?)\s*(?:h|hr|hrs|hora|horas)`
const MINUTES = String.raw`(\d{1,3})\s*(?:m|min|mins|minuto|minutos)`
const DURATION_RE = new RegExp(
  `${BEFORE}(?:${HOURS}(?:\\s*(?:y\\s*)?(\\d{1,2})(?:\\s*(?:m|min|mins|minutos))?)?|${MINUTES}|(media hora))${AFTER}`,
  'giu',
)

const WEEKDAYS: Record<string, number> = {
  lunes: 1,
  martes: 2,
  miercoles: 3,
  miércoles: 3,
  jueves: 4,
  viernes: 5,
  sabado: 6,
  sábado: 6,
  domingo: 0,
}
const DAY_WORDS = ['pasado mañana', 'pasado manana', 'hoy', 'mañana', 'manana', ...Object.keys(WEEKDAYS)]
const DUE_RE = new RegExp(`${BEFORE}(?:(?:para|antes\\s+del?|el)\\s+)*(${DAY_WORDS.join('|')})${AFTER}`, 'giu')

function durationOf(m: RegExpExecArray): number | null {
  if (m[4]) return 30
  if (m[3]) return Number(m[3])
  const hours = Number(m[1].replace(',', '.'))
  return Math.round(hours * 60) + (m[2] ? Number(m[2]) : 0)
}

function dueOf(word: string, today: string, weekdayFrom: string): { date: string; label: string } {
  const w = word.toLowerCase()
  if (w === 'hoy') return { date: today, label: 'hoy' }
  if (w.startsWith('pasado')) return { date: addDays(today, 2), label: 'pasado mañana' }
  if (w === 'mañana' || w === 'manana') return { date: addDays(today, 1), label: 'mañana' }
  const target = WEEKDAYS[w]
  const ahead = (target - parseISO(weekdayFrom).getDay() + 7) % 7
  return { date: addDays(weekdayFrom, ahead), label: w.replace('miercoles', 'miércoles').replace('sabado', 'sábado') }
}

function lastMatch(re: RegExp, text: string): RegExpExecArray | null {
  re.lastIndex = 0
  let last: RegExpExecArray | null = null
  for (let m = re.exec(text); m; m = re.exec(text)) last = m
  return last
}

function cut(text: string, m: RegExpExecArray): string {
  return text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)
}

/**
 * `ignore`: fichas que la persona quitó; su texto vuelve al título.
 * `weekdayFrom`: desde qué fecha se busca "viernes" (al anotar para otra semana, el de esa semana).
 */
export function parseTaskInput(
  raw: string,
  today: string,
  ignore: ReadonlySet<TaskTokenKind> = new Set(),
  weekdayFrom = today,
): ParsedTaskInput {
  let text = raw
  const tokens: TaskToken[] = []
  let durationMin: number | null = null
  let dueDate: string | null = null

  const dm = ignore.has('duration') ? null : lastMatch(DURATION_RE, text)
  const minutes = dm ? durationOf(dm) : null
  if (dm && minutes !== null && minutes >= MIN_DURATION && minutes <= MAX_DURATION) {
    durationMin = minutes
    tokens.push({ kind: 'duration', label: formatDuration(minutes) })
    text = cut(text, dm)
  }

  const um = ignore.has('due') ? null : lastMatch(DUE_RE, text)
  if (um) {
    const due = dueOf(um[1], today, weekdayFrom)
    dueDate = due.date
    tokens.push({ kind: 'due', label: due.label })
    text = cut(text, um)
  }

  const title = text.replace(/\s+/g, ' ').replace(/[\s,.;:–-]+$/u, '').trim()
  // Si no queda título, el texto entero era el título ("Mañana" como nombre de algo).
  if (!title) return { title: raw.trim(), durationMin: null, dueDate: null, tokens: [] }
  return { title, durationMin, dueDate, tokens }
}

export type CaptureScope = 'day' | 'week'

export interface CaptureTarget {
  /** Texto de cada opción: "Hoy" o "Vie 25"; "Esta semana" o "Esa semana". */
  label: Record<CaptureScope, string>
  /** Lo mismo dentro de una frase: "para hoy", "para esta semana". */
  phrase: Record<CaptureScope, string>
  weekStart: string
  weekdayFrom: string
}

const DAY_SHORT = new Intl.DateTimeFormat('es', { weekday: 'short' })

/** A qué día y a qué semana iría una tarea anotada desde `day`. */
export function captureTarget(day: string, today: string): CaptureTarget {
  const weekStart = startOfWeek(day)
  const thisWeek = weekStart === startOfWeek(today)
  const short = DAY_SHORT.format(parseISO(day)).replace('.', '')
  return {
    label: {
      day: day === today ? 'Hoy' : `${short.charAt(0).toUpperCase()}${short.slice(1)} ${parseISO(day).getDate()}`,
      week: thisWeek ? 'Esta semana' : 'Esa semana',
    },
    phrase: {
      day: day === today ? 'para hoy' : `para el ${formatWeekday(day).toLowerCase()}`,
      week: thisWeek ? 'para esta semana' : 'para esa semana',
    },
    weekStart,
    weekdayFrom: weekStart > today ? weekStart : today,
  }
}

/** "Se anota para esta semana, 30 min, con plazo el jueves." */
export function taskReadback(parsed: ParsedTaskInput, when: string): string {
  const duration = parsed.tokens.find((t) => t.kind === 'duration')
  const due = parsed.tokens.find((t) => t.kind === 'due')
  const parts = [when, duration?.label, due && `con plazo ${due.label === 'hoy' || due.label.includes('mañana') ? due.label : `el ${due.label}`}`]
  return `Se anota ${parts.filter(Boolean).join(', ')}.`
}
