/**
 * Tipos de dominio de la app.
 *
 * Convención: en la base de datos las columnas son snake_case; en la app
 * trabajamos siempre con estos tipos en camelCase. El mapeo vive en los
 * servicios (src/services), no se filtra a la UI.
 */

/** Áreas de la vida (nichos). Es la taxonomía única que comparten metas y onboarding. */
export type NicheId =
  | 'salud'
  | 'finanzas'
  | 'carrera'
  | 'aprendizaje'
  | 'relaciones'
  | 'creatividad'
  | 'bienestar'
  | 'otra'

/**
 * Color propio de una meta: una clave de la paleta cerrada (los mismos 8 tonos
 * de área ya verificados en contraste). Catálogo y nombres en lib/goalAccent.ts.
 */
export type GoalColor = NicheId

/** Modo elegido en el onboarding: una sola meta (enfocado) o varias en paralelo. */
export type FocusMode = 'single' | 'multi'

export type GoalStatus = 'active' | 'paused' | 'done' | 'archived'

/** De dónde salió un ítem del plan del día. */
export type TaskSource = 'user' | 'goal' | 'suggested'

export type TaskStatus = 'pending' | 'done' | 'postponed'

/** Frecuencia con la que una meta pide una acción en el plan diario. */
export type Cadence = 'daily' | 'weekdays' | 'thrice_week' | 'weekly'

/** Momento del día en que al usuario le resulta más fácil cumplir. */
export type PreferredMoment = 'morning' | 'midday' | 'evening'

/** Perfil del usuario (1:1 con auth.users en Supabase). */
export interface Profile {
  id: string
  /** @deprecated El modo Enfoque se elimina en Fase 2; no usar en código nuevo. */
  focusMode: FocusMode
  primaryNiche: NicheId | null
  /** Fecha en que terminó el onboarding; null = todavía no lo completó. */
  onboardedAt: string | null
  /** Defaults capturados en onboarding (alimentan el wizard). */
  preferredMoment: PreferredMoment | null
  defaultSessionMinutes: number | null
  /** Meta prioritaria ⭐ opcional: ordena el día, no oculta nada. */
  priorityGoalId: string | null
  /** URL pública de la foto de perfil; null = sin foto (se muestra la inicial). */
  avatarUrl: string | null
  /** Hora "HH:MM" del resumen diario por push; null = desactivado. */
  dailyDigestTime: string | null
  /** Ciclo de enfoque de tareas (pomodoro opcional); 25/5 si falta la migración 0023. */
  focusMinutes: number
  breakMinutes: number
  createdAt: string
}

export interface Goal {
  id: string
  userId: string
  /** ¿Qué quieres lograr? */
  title: string
  /** ¿Por qué? — ancla emocional que la app recuerda en momentos de fricción. */
  why: string | null
  /** ¿Para cuándo? — ISO date (yyyy-mm-dd) o null si no definió fecha. */
  targetDate: string | null
  /** Área de la vida en la que cae. */
  area: NicheId
  /** ¿Cómo vas a saber que lo lograste? (criterio observable) */
  successCriteria: string | null
  /** Plantilla (Mecanismo F) de la que deriva su estructura y acciones. */
  templateKey: string
  /** Última revisión guiada de esta meta (ISO), o null si nunca se revisó. */
  lastReviewedAt: string | null
  status: GoalStatus
  createdAt: string
  completedAt: string | null
  /** Color elegido por la persona; null = el del área. */
  color: GoalColor | null
  /** Ruta de la foto de portada en el bucket privado 'goal-covers' (null = sin foto). */
  coverPath: string | null
  /** Si la foto se muestra también en la tarjeta (en la cabecera siempre). */
  coverOnCard: boolean
}

/** Un ítem del plan del día. */
export interface Task {
  id: string
  userId: string
  /** Meta de la que deriva, o null si es una tarea propia del usuario. */
  goalId: string | null
  title: string
  /** Día al que pertenece el ítem (yyyy-mm-dd); null = de la semana, sin día. */
  planDate: string | null
  /** Lunes de la semana para la que se anotó; solo cuenta mientras no tiene día. */
  weekStart: string | null
  /** Hora de inicio (HH:MM); exige planDate. */
  startTime: string | null
  /** Tiempo estimado en minutos. */
  durationMin: number | null
  /** Plazo (yyyy-mm-dd): último día para tenerla hecha. */
  dueDate: string | null
  /** Segundos reales acumulados con el cronómetro de enfoque. */
  spentSeconds: number
  /** Inicio del intervalo de enfoque en curso; null = detenido. */
  focusStartedAt: string | null
  source: TaskSource
  status: TaskStatus
  createdAt: string
  doneAt: string | null
  /** Área (color) de una tarea suelta (0022). null/ausente = sin elegir. */
  area?: NicheId | null
}

/** Plantilla pre-armada por tipo de meta (Mecanismo F). */
export interface GoalTemplate {
  key: string
  /** Etiqueta corta que ve el usuario al elegir tipo de meta. */
  label: string
  /** Área por defecto que sugiere esta plantilla. */
  defaultArea: NicheId
  /** Una línea explicando para qué sirve. */
  description: string
  /** Palabras clave para detectar la plantilla desde el título de la meta. */
  keywords: string[]
  /** Hitos típicos del camino. */
  milestones: string[]
  /** Pool de acciones cortas y concretas para el plan del día. */
  actions: string[]
  /** Con qué frecuencia esta meta pide una acción. */
  cadence: Cadence
  /** Cada cuántos días se sugiere revisar la meta. */
  reviewEveryDays: number
}

/** Un evento de la agenda/calendario del usuario (Sección 4). */
export interface CalendarEvent {
  id: string
  userId: string
  /** Meta opcional asociada (Sección 4.2). null = evento suelto. */
  goalId: string | null
  title: string
  notes: string | null
  /** Día del evento (yyyy-mm-dd). */
  date: string
  /** Hora de inicio "HH:MM", o null si es de día completo. */
  startTime: string | null
  endTime: string | null
  allDay: boolean
  /** Cuándo se marcó como hecho, o null si sigue pendiente (0014). */
  doneAt: string | null
  createdAt: string
  /** Área (color) de un evento sin meta (0022). null/ausente = sin elegir. */
  area?: NicheId | null
}

/** Cómo se mide una sesión: tiempo (minutos) o cantidad (páginas, km…). */
export type TargetKind = 'time' | 'count'

/** Hito propio de UNA meta. Editable; se marca individualmente. */
export interface Milestone {
  id: string
  goalId: string
  userId: string
  title: string
  /** Orden dentro del camino (0-based). */
  position: number
  targetDate: string | null
  /** Cuándo se cumplió; null = pendiente. */
  doneAt: string | null
  createdAt: string
}

/**
 * Un bloque/momento comprometido: "los lunes, 25 min, a las 19:00".
 * Un día puede tener varios bloques. weekday: lunes=0 … domingo=6.
 */
export interface ScheduleBlock {
  id: string
  goalId: string
  userId: string
  weekday: number
  targetKind: TargetKind
  /** Minutos si targetKind='time'; cantidad si 'count'. */
  targetValue: number
  /** Unidad para 'count' ("páginas", "km"…); null para 'time'. */
  unit: string | null
  /** Hora preferida "HH:MM", o null si todavía no la fijó. */
  startTime: string | null
  createdAt: string
}

export type SessionStatus =
  | 'pending'
  | 'running'
  | 'done'
  | 'partial'
  | 'missed'
  | 'unconfirmed'
  | 'skipped'

/** Una sesión de trabajo real sobre una meta, generada desde el compromiso. */
export interface Session {
  id: string
  goalId: string
  userId: string
  /** Bloque que la generó; null = sesión espontánea. */
  scheduleId: string | null
  date: string
  targetKind: TargetKind
  targetValue: number
  unit: string | null
  plannedTime: string | null
  startedAt: string | null
  endedAt: string | null
  /** Minutos (time) o cantidad (count) realmente hechos. */
  actualValue: number | null
  status: SessionStatus
  /** Pausa del cronómetro: cuándo se pausó y cuánto acumula en pausas. */
  pausedAt: string | null
  pausedTotalSeconds: number
  /** Diario de avances: qué lograste en esta sesión (opcional). */
  accomplishment: string | null
  createdAt: string
}

/* ===== Hábitos diarios (zona nueva 2026-06) ================================ */

/** Rutina de un toque: sin etapas ni cronómetro. Marcar = cumplido hoy. */
/** Claves de la paleta de identidad de un hábito (tokens --habit-<clave>). */
export type HabitColor =
  | 'cyan'
  | 'green'
  | 'blue'
  | 'purple'
  | 'orange'
  | 'yellow'
  | 'pink'
  | 'gray'

export interface Habit {
  id: string
  userId: string
  title: string
  area: NicheId
  /** Días en que aplica (lunes=0 … domingo=6). Vacío = todos los días. */
  weekdays: number[]
  /** Horas de recordatorio ("HH:MM" ordenadas). La repetición i tiene hora
   *  solo si existe times[i]; null o vacío = sin hora fija. */
  times: string[] | null
  /** Emoji del azulejo. null = usa el icono de su área. */
  icon: string | null
  /** Color del azulejo. null = usa el color de su área. */
  color: HabitColor | null
  /** Unidad de la repetición ("vasos", "páginas"). null = sin unidad. */
  unit: string | null
  /** Repeticiones del día (el objetivo). Siempre >= 1. */
  timesPerDay: number
  /** Pausado hasta esa fecha inclusive (ISO yyyy-mm-dd); null = activo. */
  pausedUntil: string | null
  /** Meta a la que suma este hábito (opcional). */
  goalId: string | null
  createdAt: string
  archivedAt: string | null
}

/** Marca de una repetición de un hábito en un día. */
export interface HabitCheck {
  habitId: string
  date: string
  /** Repetición marcada: el slot i corresponde a times[i]; sin times es 0. */
  slot: number
  /** Momento exacto de la marca (ISO completo), si la fila lo trae. */
  at?: string
}

/** Día que el usuario decidió saltar para un hábito: ese día no aplica. */
export interface HabitSkip {
  habitId: string
  date: string
}

/* ===== Aprender (micro-lecciones de crecimiento) =========================== */

/** Lección de 2 minutos: una idea + cómo aplicarla hoy. */
export interface LearnLesson {
  id: string
  title: string
  /** La idea central, en 2-4 frases claras (modo "Resumen"). */
  idea: string
  /** La misma idea a fondo: mecanismo, ejemplo y matiz, en 250-350 palabras
   *  (modo "A fondo"). Párrafos separados por '\n\n'. */
  ideaLong: string
  /** Cómo aplicarla hoy mismo, concreto. */
  apply: string
  /** Acción sugerida: convertir la lección en un hábito o una meta. */
  cta?: { kind: 'habit' | 'goal'; title: string; area: NicheId }
}

/** Colección de lecciones con un hilo conductor. */
export interface LearnCollection {
  id: string
  title: string
  blurb: string
  area: NicheId
  lessons: LearnLesson[]
}

/** Dónde vive una nota: bandeja (sin clasificar), una meta, un área o Ideas. */
export type NotePlace = 'inbox' | 'goal' | 'area' | 'ideas'

/** Un renglón de una nota tipo checklist. */
export interface NoteItem {
  text: string
  done: boolean
  /** Un nivel de sangría (hijo del elemento anterior). Solo se guarda si es true. */
  indented?: boolean
}

export interface Note {
  id: string
  userId: string
  title: string | null
  body: string
  /** Checklist; null = nota de texto. */
  items: NoteItem[] | null
  place: NotePlace
  goalId: string | null
  area: NicheId | null
  pinned: boolean
  archivedAt: string | null
  createdAt: string
  updatedAt: string
}
