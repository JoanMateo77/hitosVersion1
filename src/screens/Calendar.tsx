import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useSession } from '@/app/session'
import type { CalendarEvent, Goal, Habit, HabitCheck, HabitSkip, ScheduleBlock, Session, Task } from '@/lib/types'
import { listGoals } from '@/services/goals'
import {
  loadHabitAgenda,
  clearHabitDayOverride,
  setHabitCheck,
  setHabitDayTimes,
  type HabitDayOverride,
} from '@/services/habits'
import { habitDayRow, habitTogglePlan, habitWithDayTimes, habitsDueOn, skipSetOf } from '@/domain/habits'
import {
  createEvent,
  deleteEvent,
  restoreEvent,
  listEventsInRange,
  setEventDone,
  updateEvent,
  type EventInput,
} from '@/services/events'
import { groupByDate, inSameMonth, monthGrid, weekDays } from '@/domain/calendar'
import {
  WEEKDAY_PLURALS,
  minutesToTime,
  preferredStartTime,
  timeToMinutes,
  type CommitmentBlockDraft,
} from '@/domain/commitment'
import { editBlockDays, editBlockValue, type EditScope } from '@/domain/scheduleEdit'
import { assignEventsToSessions, rangeLabel, sessionSpan } from '@/domain/agenda'
import {
  CLOSED_STATES,
  agendaTargetLabel,
  canSkip,
  isOpenToday,
  sessionStateLabel,
  weekDaySummary,
  type DayAgendaSession,
  monthDots,
  type DayHabitRowItem,
} from '@/screens/calendar/agendaItems'
import { EventCheck } from '@/screens/calendar/EventCheck'
import { DayAgenda } from '@/screens/calendar/DayAgenda'
import { WeekDay } from '@/screens/calendar/WeekDay'
import { AddSheet } from '@/screens/calendar/AddSheet'
import { AreaColorPicker } from '@/screens/calendar/AreaColorPicker'
import { DAY_AREAS, type DayArea } from '@/domain/dayPlan'
import { DayPlannerSheet } from '@/screens/calendar/DayPlannerSheet'
import { WeekPlannerSheet } from '@/screens/calendar/WeekPlannerSheet'
import { weekPlanDay } from '@/domain/weekPlan'
import { buildDayPlannerContext, weekTasksForAi } from '@/screens/calendar/dayPlannerItems'
import type { DayOpExecutors } from '@/domain/dayOps'
import {
  createTask as createTaskRow,
  deleteTask,
  restoreTask,
  listTasksForAgenda,
  setTaskStatus,
  updateTask,
  type TaskPatch,
} from '@/services/tasks'
import { gapSuggestions, sortForWeek, unscheduled, weekLoad } from '@/domain/weekTasks'
import { dropPatch, undoPatch } from '@/domain/taskDrop'
import { useTaskDrag } from '@/screens/tasks/useTaskDrag'
import { GapSheet } from '@/screens/calendar/GapSheet'
import { TaskSheet } from '@/screens/tasks/TaskSheet'
import { WeekTray } from '@/screens/calendar/WeekTray'
import { TaskCapture, type CapturedTask, type CaptureScope } from '@/screens/tasks/TaskCapture'
import { BlockEditSection, ScopeSave } from '@/screens/calendar/BlockEditSection'
import { dueBlocksForDate } from '@/domain/sessions'
import { applyScheduleChange, listScheduleForGoal, listScheduleForUser } from '@/services/schedule'
import {
  createSpontaneousSession,
  deleteSession,
  restoreSession,
  generateSessionsForDate,
  listSessionsInRange,
  setSessionPlannedTime,
  skipSession,
  unskipSession,
  SESSION_CHANGED_MESSAGE,
} from '@/services/sessions'
import { nicheAccent } from '@/lib/nicheAccent'
import { goalAccent } from '@/lib/goalAccent'
import { friendlyError } from '@/lib/errors'
import { clearFormDraft, loadFormDraft, saveFormDraft } from '@/lib/formDraft'
import { EVENT_EDIT_DRAFT_PREFIX } from '@/lib/sessionLeftovers'
import {
  addDays,
  addMonths,
  dayOfMonth,
  formatAmount,
  formatMonthYear,
  formatTime12,
  formatWeekday,
  formatWeekdayInline,
  formatWeekRange,
  isToday,
  startOfWeek,
  todayISO,
} from '@/lib/date'
import { LoadError } from '@/components/LoadError'
import { SkeletonList } from '@/components/Skeleton'
import {
  IconBack,
  IconCheck,
  IconChevronRight,
  IconClose,
  IconPencil,
  IconPlus,
  IconSparkle,
} from '@/components/icons'
import { Sheet } from '@/components/Sheet'
import { NicheIcon } from '@/components/NicheGlyph'
import { useToast } from '@/app/toast'
import { sessionCache } from '@/lib/sessionCache'
import { useCacheMirror } from '@/hooks/useCacheMirror'
import { useDiscardGuard } from '@/hooks/useDiscardGuard'
import { useOnAppReturn } from '@/hooks/useOnAppReturn'
import { WEEKDAY_ABBR } from '@/domain/weekdays'
import { focusOnMount } from '@/lib/focus'

type View = 'day' | 'week' | 'month'

/** Instantánea de datos cacheada por sesión (por rango de fechas) para pintar al instante. */
type CalSnapshot = {
  events: CalendarEvent[]
  goals: Goal[]
  blocks: ScheduleBlock[]
  sessions: Session[]
  habits: Habit[]
  habitChecks: HabitCheck[]
  habitOverrides: HabitDayOverride[]
  habitSkips: HabitSkip[]
  /** Con día en el rango y, en la vista de semana, también las de la semana sin día. */
  tasks: Task[]
  weekTasksAvailable: boolean
}

/** Mensaje al guardar la hora de una sesión (o de su bloque recurrente). */
/** Etiquetas del control de vista (cortas: el control comparte fila con la navegación). */
const VIEW_LABELS = { day: 'Día', week: 'Semana', month: 'Mes' } as const

function timeSavedMessage(time: string | null, block: ScheduleBlock | null, allDays: boolean): string {
  if (!time) return 'Hora quitada.'
  if (!block) return `Hora fijada: ${formatTime12(time)}.`
  if (allDays) return `Listo: ${formatTime12(time)} en todos los días de esta meta.`
  return `Listo: todos los ${WEEKDAY_PLURALS[block.weekday]} a las ${formatTime12(time)}.`
}

/** Sin la migración 0017 o si la sesión cambió, el servicio avisa con un mensaje propio: se muestra tal cual. */
function skipError(err: unknown, fallback: string): string {
  return err instanceof Error && (err.message.includes('0017') || err.message === SESSION_CHANGED_MESSAGE)
    ? err.message
    : friendlyError(err, fallback)
}

/** ¿Pantalla de escritorio? Sin matchMedia (entornos raros) se asume móvil. */
function isDesktopWidth(): boolean {
  try {
    return window.matchMedia('(min-width: 1024px)').matches
  } catch {
    return false
  }
}

/** Fin de un evento movido: tope a las 23:59 (sin pasar a la madrugada); sin fin si quedaría antes del inicio. */
function shiftedEnd(rawMinutes: number, start: string): string | null {
  if (rawMinutes >= 24 * 60) return '23:59'
  if (rawMinutes <= timeToMinutes(start)) return null
  return minutesToTime(rawMinutes)
}

function eventSaveLabel(saving: boolean, editing: boolean): string {
  if (saving) return 'Guardando…'
  return editing ? 'Guardar cambios' : 'Crear evento'
}

/** Botón de la hoja de un bloque: hoy se empieza o se continúa; otro día, se mira. */
function openSessionLabel(today: boolean, status: Session['status']): string {
  if (!today) return 'Ver el detalle de la sesión'
  return status === 'running' ? 'Continuar la sesión' : 'Empezar ahora'
}

/**
 * Hora inicial del editor de eventos: el borrador guardado gana; si se edita
 * un evento, la suya (o vacío); si es nuevo, la del hueco elegido.
 */
function initialTime(draft: unknown, existing: string | null | undefined, preset: string | undefined): string {
  if (typeof draft === 'string') return draft
  if (existing !== undefined) return existing ?? ''
  return preset ?? ''
}

/** ?d=YYYY-MM-DD válido, o null. */
function isoDateParam(value: string | null): string | null {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null
}

function rangeTitle(view: View, selected: string, week: string[], anchor: string): string {
  if (view === 'day') return formatWeekday(selected)
  if (view === 'week') return formatWeekRange(week[0], week[6])
  return formatMonthYear(anchor)
}

/** Orientación temporal: deja claro si miras el pasado (lo que hiciste) o el futuro (planificar). */
function DayContextBanner({ past, onToday }: Readonly<{ past: boolean; onToday: () => void }>) {
  return (
    <output className={`alert${past ? '' : ' faint'}`}>
      {past ? 'Estás viendo un día pasado: esto fue lo que hiciste.' : 'Día futuro: lo que agregues aquí queda planificado.'}{' '}
      <button type="button" className="btn--link" onClick={onToday}>
        Volver a hoy
      </button>
    </output>
  )
}

/**
 * Agenda / calendario propio del usuario (Sección 4): vistas día / semana / mes,
 * eventos con horario opcional y vínculo opcional a una meta. La semana arranca
 * el lunes. No sincroniza con Google (queda fuera del alcance de este MVP).
 */
export function Calendar() {
  const { userId, profile } = useSession()
  const navigate = useNavigate()
  const { toast } = useToast()

  // Hora sugerida para el TimeSheet según el momento preferido del perfil.
  const suggestedTime = preferredStartTime(profile.preferredMoment)

  const [params] = useSearchParams()
  // ?d=YYYY-MM-DD (p. ej. al tocar un evento en Today) abre ese día directo.
  const initialDate = isoDateParam(params.get('d'))
  // En el teléfono la agenda abre en el DÍA (lo inmediato primero); en
  // escritorio abre en MES, que ahí es la vista de calendario completa.
  const [view, setView] = useState<View>(() => (isDesktopWidth() ? 'month' : 'day'))
  // En escritorio la semana abre todos los días (hay espacio); en móvil, solo hoy.
  const [desktop] = useState(isDesktopWidth)
  const [anchor, setAnchor] = useState(initialDate ?? todayISO()) // mes / semana de referencia
  const [selected, setSelected] = useState(initialDate ?? todayISO()) // día activo
  const grid = useMemo(() => monthGrid(anchor), [anchor])
  const week = useMemo(() => weekDays(anchor), [anchor])

  // Rango a traer según la vista (el de mes cubre la grilla completa de 6 semanas).
  const [from, to] = useMemo<[string, string]>(() => {
    if (view === 'week') return [week[0], week[6]]
    if (view === 'day') return [selected, selected]
    return [grid[0][0], grid[5][6]]
  }, [view, week, grid, selected])

  // Cache de sesión por rango: al volver a la agenda se pinta al instante lo último.
  const cacheKey = `cal:${userId}:${from}:${to}`
  const cached = sessionCache.get<CalSnapshot>(cacheKey)

  const [events, setEvents] = useState<CalendarEvent[]>(cached?.events ?? [])
  const [goals, setGoals] = useState<Goal[]>(cached?.goals ?? [])
  const [blocks, setBlocks] = useState<ScheduleBlock[]>(cached?.blocks ?? [])
  const [sessions, setSessions] = useState<Session[]>(cached?.sessions ?? [])
  const [habits, setHabits] = useState<Habit[]>(cached?.habits ?? [])
  const [habitChecks, setHabitChecks] = useState<HabitCheck[]>(cached?.habitChecks ?? [])
  // Excepciones "día reorganizado" (0015): horas de hábitos SOLO de una fecha.
  const [habitOverrides, setHabitOverrides] = useState<HabitDayOverride[]>(
    cached?.habitOverrides ?? [],
  )
  // Saltos ("saltar hoy") del rango visible (0016): día no aplicable para el hábito.
  const [habitSkips, setHabitSkips] = useState<HabitSkip[]>(cached?.habitSkips ?? [])
  const [tasks, setTasks] = useState<Task[]>(cached?.tasks ?? [])
  const [weekTasksAvailable, setWeekTasksAvailable] = useState(cached?.weekTasksAvailable ?? false)
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  // block null = sesión espontánea (una sola fecha, sin recurrencia): se le pone
  // hora a esa sesión y se puede quitar. block presente = compromiso recurrente.
  const [timeSheet, setTimeSheet] = useState<{ goal: Goal; block: ScheduleBlock | null; session: Session | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<{
    event: CalendarEvent | null
    date: string
    /** Prefijado "Con horario" al tocar un hueco libre de la grilla. */
    presetStart?: string
    presetEnd?: string
  } | null>(null)
  // Bloque de sesión abierto en su hoja (plan, quick-add y acción principal).
  const [blockSheet, setBlockSheet] = useState<{ sessionKey: string; day: string } | null>(null)
  // Día abierto en la hoja "Reorganizar el día" (horas solo de esa fecha).
  const [reorganizing, setReorganizing] = useState<string | null>(null)
  // Día abierto en "Organizar con IA" (?organizar=1 desde Hoy lo abre al entrar).
  const [organizing, setOrganizing] = useState<string | null>(() =>
    params.get('organizar') === '1' ? (initialDate ?? todayISO()) : null,
  )
  // "Repartir con IA" de la vista Semana.
  const [planningWeek, setPlanningWeek] = useState(false)
  // Sesiones proyectadas que la IA materializó: clave del borrador → id real
  // (la clave "p-…" deja de existir al materializar; deshacer la necesita).
  // Deshacer devuelve la hora pero la sesión queda materializada (fila real):
  // si luego cambia el bloque semanal, ese día ya no lo sigue. Igual que
  // "Reorganizar el día" a mano.
  const plannedSessionIds = useRef(new Map<string, string>())
  // Día para el que se está sumando una sesión espontánea desde la agenda.
  const [planning, setPlanning] = useState<string | null>(null)
  // Día para el que se abrió la hoja del "+".
  const [adding, setAdding] = useState<string | null>(null)
  // Hoja de captura de una tarea: día de referencia y opción marcada al abrir.
  const [capture, setCapture] = useState<{ day: string; scope: CaptureScope } | null>(null)
  // Hueco libre tocado con tareas de la semana que caben: se ofrecen antes del formulario.
  const [gapPick, setGapPick] = useState<{ day: string; startMin: number; endMin: number; suggestions: Task[] } | null>(null)
  // Reloj de la línea "Ahora": un tick por minuto alcanza.
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])
  // A qué rango pertenecen los datos en memoria. Uno que no lo cubre no se pinta:
  // un día sin cargar se vería como un día vacío.
  const [shown, setShown] = useState<{ key: string; from: string; to: string } | null>(
    cached === undefined ? null : { key: cacheKey, from, to },
  )
  const ready = shown !== null && shown.from <= from && shown.to >= to
  const [reloads, setReloads] = useState(0)
  const reload = () => setReloads((n) => n + 1)
  useOnAppReturn(reload)

  useEffect(() => {
    let active = true
    function show(snap: CalSnapshot) {
      setEvents(snap.events)
      setGoals(snap.goals)
      setBlocks(snap.blocks)
      setSessions(snap.sessions)
      setHabits(snap.habits)
      setHabitChecks(snap.habitChecks)
      setHabitOverrides(snap.habitOverrides)
      setHabitSkips(snap.habitSkips)
      setTasks(snap.tasks)
      setWeekTasksAvailable(snap.weekTasksAvailable)
      setShown({ key: cacheKey, from, to })
    }
    async function load() {
      try {
        setError(null)
        const known = sessionCache.get<CalSnapshot>(cacheKey)
        if (known) show(known)
        const [evs, gs, blks, sess, habs, tks] = await Promise.all([
          listEventsInRange(userId, from, to),
          listGoals(userId),
          listScheduleForUser(userId),
          listSessionsInRange(userId, from, to),
          // La agenda sigue sirviendo sin hábitos o sin tareas, pero dice que faltan.
          loadHabitAgenda(userId, from, to).catch(() => null),
          listTasksForAgenda(userId, from, to).catch(() => null),
        ])
        if (!active) return
        show({
          events: evs,
          goals: gs,
          blocks: blks,
          sessions: sess,
          habits: habs?.habits ?? known?.habits ?? [],
          habitChecks: habs?.checks ?? known?.habitChecks ?? [],
          habitOverrides: habs?.overrides ?? known?.habitOverrides ?? [],
          habitSkips: habs?.skips ?? known?.habitSkips ?? [],
          tasks: tks?.tasks ?? known?.tasks ?? [],
          weekTasksAvailable: tks?.available ?? known?.weekTasksAvailable ?? false,
        })
        const missing = [habs ? '' : 'tus hábitos', tks ? '' : 'tus tareas'].filter(Boolean)
        if (missing.length > 0) setError(`No pudimos cargar ${missing.join(' ni ')}.`)
      } catch (err) {
        if (active) setError(friendlyError(err, 'No se pudo cargar tu agenda.'))
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [userId, from, to, cacheKey, reloads])

  // Refleja al cache lo mostrado (incluidos cambios optimistas), solo cuando los datos
  // corresponden al rango actual, para que al volver a la agenda se pinte al instante.
  useCacheMirror(cacheKey, shown?.key === cacheKey, {
    events,
    goals,
    blocks,
    sessions,
    habits,
    habitChecks,
    habitOverrides,
    habitSkips,
    tasks,
    weekTasksAvailable,
  })

  const eventsByDate = useMemo(() => groupByDate(events), [events])
  // Set de saltos listo para habitsDueOn: un salto hace que ese día no aplique.
  const habitSkipSet = useMemo(() => skipSetOf(habitSkips), [habitSkips])
  const goalById = useMemo(() => new Map(goals.map((g) => [g.id, g] as const)), [goals])
  const activeGoals = useMemo(() => goals.filter((g) => g.status === 'active'), [goals])

  // Fechas objetivo de metas activas, para marcarlas en la agenda (Sección 4.2).
  const deadlinesByDate = useMemo(() => {
    const m = new Map<string, Goal[]>()
    for (const g of goals) {
      if (g.status === 'active' && g.targetDate) {
        const list = m.get(g.targetDate)
        if (list) list.push(g)
        else m.set(g.targetDate, [g])
      }
    }
    return m
  }, [goals])

  const today = todayISO()
  const weekTray = useMemo(() => sortForWeek(unscheduled(tasks, week[0])), [tasks, week])
  const openTask = openTaskId ? (tasks.find((t) => t.id === openTaskId) ?? null) : null

  /** Sesiones del día: filas reales + proyección del compromiso hacia adelante. */
  function daySessions(day: string): DayAgendaSession[] {
    const real = sessions.filter((s) => s.date === day)
    const items: DayAgendaSession[] = []
    for (const s of real) {
      const goal = goalById.get(s.goalId)
      if (!goal) continue
      items.push({
        key: s.id,
        goal,
        time: s.plannedTime,
        span: sessionSpan(s.plannedTime, s.targetKind, s.targetValue),
        state: s.status,
        targetLabel: agendaTargetLabel(s.targetKind, s.targetValue, s.unit),
        session: s,
        block: blocks.find((b) => b.id === s.scheduleId) ?? null,
      })
    }
    if (day >= today) {
      for (const b of dueBlocksForDate(blocks, day)) {
        if (real.some((sx) => sx.scheduleId === b.id)) continue
        const goal = goalById.get(b.goalId)
        if (goal?.status !== 'active') continue
        items.push({
          key: `p-${b.id}-${day}`,
          goal,
          time: b.startTime,
          span: sessionSpan(b.startTime, b.targetKind, b.targetValue),
          state: 'projected',
          targetLabel: agendaTargetLabel(b.targetKind, b.targetValue, b.unit),
          session: null,
          block: b,
        })
      }
    }
    return items.sort((a, b2) => (a.time ?? '99').localeCompare(b2.time ?? '99'))
  }

  /** Excepción de horario de un hábito para esa fecha, si existe. */
  function overrideFor(habitId: string, day: string): HabitDayOverride | null {
    return habitOverrides.find((o) => o.habitId === habitId && o.date === day) ?? null
  }

  /** Hábitos que tocan en un día: UNA fila por hábito, con las horas efectivas de esa fecha. */
  function dayHabitRows(day: string): DayHabitRowItem[] {
    const effective = habits.map((h) => habitWithDayTimes(h, overrideFor(h.id, day)))
    return habitsDueOn(effective, day, habitSkipSet).map((h) => ({
      key: `h-${h.id}-${day}`,
      habit: h,
      ...habitDayRow(h, habitChecks, day),
    }))
  }

  /** Marca la siguiente repetición (o desmarca la última) desde la agenda; optimista, con revert. */
  async function toggleHabitRow(it: DayHabitRowItem, day: string) {
    const { slot, add } = habitTogglePlan(it.habit, habitChecks, day)
    const check: HabitCheck = { habitId: it.habit.id, date: day, slot }
    const without = (list: HabitCheck[]) =>
      list.filter((c) => !(c.habitId === check.habitId && c.date === day && c.slot === slot))
    setHabitChecks((prev) => (add ? [...prev, check] : without(prev)))
    try {
      await setHabitCheck(userId, it.habit.id, day, add, slot)
    } catch {
      setHabitChecks((prev) => (add ? without(prev) : [...prev, check]))
      toast('No se pudo marcar el hábito.')
    }
  }

  /**
   * Marca o desmarca un evento como hecho (optimista, con revert). El estado
   * `events` alimenta el mirror del cache, así que el toggle también persiste
   * en la instantánea de sesión.
   */
  async function toggleEventDone(e: CalendarEvent) {
    const done = !e.doneAt
    const optimistic = done ? new Date().toISOString() : null
    setEvents((prev) => prev.map((x) => (x.id === e.id ? { ...x, doneAt: optimistic } : x)))
    try {
      const updated = await setEventDone(e.id, done)
      setEvents((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
    } catch (err) {
      setEvents((prev) => prev.map((x) => (x.id === e.id ? { ...x, doneAt: e.doneAt } : x)))
      const friendly =
        err instanceof Error && (err as Error & { code?: string }).code === 'missing-column'
          ? err.message
          : 'No se pudo marcar el evento.'
      toast(friendly)
    }
  }

  /** Cambio de una tarea, optimista, con su reverso si el servidor no lo acepta. */
  async function changeTask(task: Task, optimistic: Partial<Task>, save: () => Promise<Task>, failMsg: string) {
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, ...optimistic } : x)))
    try {
      const updated = await save()
      setTasks((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
    } catch (err) {
      setTasks((prev) => prev.map((x) => (x.id === task.id ? task : x)))
      toast(friendlyError(err, failMsg))
    }
  }

  function toggleTask(task: Task) {
    const next = task.status === 'done' ? 'pending' : 'done'
    void changeTask(task, { status: next }, () => setTaskStatus(task.id, next), 'No se pudo marcar la tarea.')
  }

  function saveTask(task: Task, patch: TaskPatch) {
    setOpenTaskId(null)
    const optimistic: Partial<Task> = { ...patch }
    if (patch.planDate === null) optimistic.startTime = null
    void changeTask(task, optimistic, () => updateTask(task.id, patch), 'No se pudo guardar la tarea.')
  }

  function assignTaskDay(task: Task, day: string) {
    void changeTask(task, { planDate: day }, () => updateTask(task.id, { planDate: day }), 'No se pudo mover la tarea.')
  }

  /** Aviso de algo quitado con "Deshacer"; si no se puede devolver, lo dice. */
  function toastUndo(message: string, bringBack: () => Promise<void>) {
    toast(message, 'default', {
      action: {
        label: 'Deshacer',
        onAction: () =>
          void bringBack().catch((err: unknown) => toast(friendlyError(err, 'No se pudo deshacer.'), 'warning')),
      },
    })
  }

  async function removeTask(task: Task) {
    setOpenTaskId(null)
    setTasks((prev) => prev.filter((x) => x.id !== task.id))
    try {
      await deleteTask(task.id)
      toastUndo('Tarea eliminada.', async () => {
        const back = await restoreTask(task)
        setTasks((prev) => [...prev, back])
      })
    } catch (err) {
      setTasks((prev) => [...prev, task])
      toast(friendlyError(err, 'No se pudo eliminar la tarea.'))
    }
  }

  function handleSession(it: DayAgendaSession, day: string) {
    // Todo bloque abre su hoja: ahí viven el plan (checklist + quick-add) y la
    // acción según estado (cronómetro, detalle de solo lectura o fijar hora).
    setBlockSheet({ sessionKey: it.key, day })
  }

  /** Bloques de una meta (puede tener varios el mismo día). */
  function goalBlocksOf(goalId: string): ScheduleBlock[] {
    return blocks.filter((b) => b.goalId === goalId)
  }

  /**
   * Guarda la agenda deseada de UNA meta por diferencias (conserva ids e
   * historial) y relee las sesiones del rango: la sincronización pudo borrar o
   * mover pendientes. Si falla a medias, se reflejan los bloques que quedaron.
   */
  async function applyGoalSchedule(goalId: string, desired: CommitmentBlockDraft[]) {
    const replaceGoalBlocks = (next: ScheduleBlock[]) =>
      setBlocks((prev) => [...prev.filter((b) => b.goalId !== goalId), ...next])
    try {
      replaceGoalBlocks(await applyScheduleChange(userId, goalId, desired, today))
    } catch (err) {
      const reloaded = await listScheduleForGoal(goalId).catch(() => null)
      if (reloaded) replaceGoalBlocks(reloaded)
      throw err
    } finally {
      const fresh = await listSessionsInRange(userId, from, to).catch(() => null)
      if (fresh) setSessions(fresh)
    }
  }

  async function saveSessionTime(time: string | null, scope: EditScope) {
    const ts = timeSheet
    setTimeSheet(null)
    if (!ts) return
    const multi = ts.block !== null && goalBlocksOf(ts.goal.id).length > 1
    try {
      if (ts.block) {
        // Compromiso recurrente: la hora va al bloque (o a los del mismo momento).
        await applyGoalSchedule(
          ts.goal.id,
          editBlockValue(goalBlocksOf(ts.goal.id), ts.block.id, { startTime: time }, scope),
        )
      }
      if (ts.session) {
        const updatedSession = await setSessionPlannedTime(ts.session.id, time)
        setSessions((prev) => prev.map((sx) => (sx.id === updatedSession.id ? updatedSession : sx)))
      }
      toast(timeSavedMessage(time, ts.block, multi && scope === 'all'), 'success')
    } catch {
      toast('No se pudo guardar la hora.')
    }
  }

  /** Días de la meta desde un bloque: los quitados pierden sus bloques, los nuevos copian este. */
  async function saveBlockDays(it: DayAgendaSession, weekdays: number[]) {
    if (!it.block) return
    try {
      await applyGoalSchedule(it.goal.id, editBlockDays(goalBlocksOf(it.goal.id), it.block.id, weekdays))
      if (!weekdays.includes(it.block.weekday)) setBlockSheet(null)
      toast('Días actualizados.', 'success')
    } catch {
      toast('No se pudieron guardar los días.')
    }
  }

  async function saveBlockValue(it: DayAgendaSession, value: number, scope: EditScope) {
    if (!it.block) return
    const isTime = it.block.targetKind === 'time'
    try {
      await applyGoalSchedule(
        it.goal.id,
        editBlockValue(goalBlocksOf(it.goal.id), it.block.id, { targetValue: value }, scope),
      )
      toast(isTime ? 'Duración actualizada.' : 'Cantidad actualizada.', 'success')
    } catch {
      toast(isTime ? 'No se pudo guardar la duración.' : 'No se pudo guardar la cantidad.')
    }
  }

  /** Si la sesión cambió en otro lado, relee las del rango para mostrar su estado real. */
  async function refreshIfChanged(err: unknown) {
    if (!(err instanceof Error) || err.message !== SESSION_CHANGED_MESSAGE) return
    const fresh = await listSessionsInRange(userId, from, to).catch(() => null)
    if (fresh) setSessions(fresh)
  }

  /** Salta SOLO este día (neutro para la racha). Una proyectada se materializa primero. */
  async function skipDay(it: DayAgendaSession, day: string) {
    if (!canSkip(it.state, day, todayISO())) return
    try {
      const session = await materializeSession(it, day)
      if (!session) return
      // La hoja sigue abierta sobre la sesión real (ahí está "Deshacer salto"),
      // también si el salto falla: el ítem proyectado ya no existe.
      setBlockSheet({ sessionKey: session.id, day })
      if (session.status !== 'pending') {
        // La agenda estaba vieja: la sesión ya se hizo o empezó en otro lado.
        // materializeSession ya la sumó al estado; no se pisa.
        toast('Esta sesión ya cambió.')
        return
      }
      const updated = await skipSession(session.id)
      setSessions((prev) => prev.map((sx) => (sx.id === updated.id ? updated : sx)))
      toast('Saltado. Tu racha no se rompe.', 'success')
    } catch (err) {
      await refreshIfChanged(err)
      toast(skipError(err, 'No se pudo saltar el día.'))
    }
  }

  async function unskipDay(it: DayAgendaSession) {
    if (!it.session) return
    try {
      const updated = await unskipSession(it.session.id)
      setSessions((prev) => prev.map((sx) => (sx.id === updated.id ? updated : sx)))
      toast('Salto deshecho.', 'success')
    } catch (err) {
      await refreshIfChanged(err)
      toast(skipError(err, 'No se pudo deshacer el salto.'))
    }
  }

  /** Saca la meta de la agenda: sin bloques, sigue activa (arriba en Hoy) y conserva su historial. */
  async function removeFromAgenda(it: DayAgendaSession) {
    try {
      await applyGoalSchedule(it.goal.id, [])
      setBlockSheet(null)
      toast('La meta quedó sin agenda.', 'success')
    } catch {
      toast('No se pudo sacar la meta de la agenda.')
    }
  }

  /** Quita una sesión espontánea agregada desde la agenda. */
  async function removeSession() {
    const ts = timeSheet
    setTimeSheet(null)
    if (!ts?.session) return
    const removed = ts.session
    setSessions((prev) => prev.filter((sx) => sx.id !== removed.id))
    try {
      await deleteSession(removed.id)
      toastUndo('Sesión quitada.', async () => {
        const back = await restoreSession(removed)
        setSessions((prev) => [...prev, back])
      })
    } catch {
      setSessions((prev) => [...prev, removed])
      toast('No se pudo quitar la sesión.')
    }
  }

  /** Suma una sesión espontánea a una meta en el día elegido desde la agenda. */
  async function planSession(goal: Goal) {
    const date = planning
    setPlanning(null)
    if (!date) return
    try {
      const ownBlock = blocks.find((b) => b.goalId === goal.id)
      const created = await createSpontaneousSession(userId, goal.id, date, {
        targetKind: ownBlock?.targetKind ?? 'time',
        targetValue: ownBlock?.targetValue ?? profile.defaultSessionMinutes ?? 25,
        unit: ownBlock?.unit ?? null,
      })
      setSessions((prev) => [...prev, created])
      toast(`Sesión agregada para “${goal.title}”.`, 'success')
    } catch {
      toast('No se pudo agregar la sesión.')
    }
  }

  function shift(dir: 1 | -1) {
    if (view === 'day') setSelected((s) => addDays(s, dir))
    else if (view === 'week') {
      setAnchor((a) => addDays(a, dir * 7))
      setSelected((s) => addDays(s, dir * 7))
    } else setAnchor((a) => addMonths(a, dir))
  }

  function goToday() {
    const t = todayISO()
    setSelected(t)
    setAnchor(t)
  }

  function changeView(v: View) {
    setAnchor(selected) // al cambiar de vista, centramos en el día activo
    setView(v)
  }

  function selectDay(d: string) {
    setSelected(d)
    if (view === 'month' && !inSameMonth(d, anchor)) setAnchor(d)
  }

  async function submitEvent(input: EventInput) {
    const current = editing?.event ?? null
    const wasLinked = current?.goalId ?? null
    // Mantenemos en memoria solo lo que cae en el rango visible: si moviste un
    // evento a otra semana/mes, no queda como "fantasma" (se recarga al navegar allá).
    const inRange = (e: CalendarEvent) => e.date >= from && e.date <= to
    if (current) {
      const updated = await updateEvent(current.id, input)
      setEvents((prev) => prev.map((e) => (e.id === updated.id ? updated : e)).filter(inRange))
    } else {
      const created = await createEvent(userId, input)
      setEvents((prev) => [...prev, created].filter(inRange))
    }
    setEditing(null)
    // Si quedó vinculado a una meta (recién o ya estaba), cerramos el bucle: el
    // usuario ve cómo el tiempo de su agenda se conecta con lo que se propuso.
    if (input.goalId && input.goalId !== wasLinked) {
      const goal = goalById.get(input.goalId)
      if (goal) toast(`Lo sumamos a “${goal.title}”.`, 'success')
      else toast('Evento guardado.')
    } else {
      toast(current ? 'Evento actualizado.' : 'Evento guardado.')
    }
  }

  /**
   * La sesión real de un ítem de la agenda. Una proyectada se materializa con
   * generateSessionsForDate (misma materialización que usa Hoy), así el bloque
   * recurrente no se toca.
   */
  async function materializeSession(it: DayAgendaSession, day: string): Promise<Session | null> {
    if (it.session || !it.block) return it.session
    const generated = await generateSessionsForDate(userId, day, [it.block])
    // Lo leído es lo real: reemplaza las conocidas (pudieron cambiar en otro lado) y suma las nuevas.
    setSessions((prev) => {
      const fresh = new Map(generated.map((s) => [s.id, s] as const))
      return [...prev.filter((s) => !fresh.has(s.id)), ...generated]
    })
    return generated.find((s) => s.scheduleId === it.block?.id && s.date === day) ?? null
  }

  /** Fija la hora de UNA sesión solo ese día (hoja "Reorganizar"). */
  async function setDaySessionTime(it: DayAgendaSession, day: string, time: string | null) {
    const session = await materializeSession(it, day)
    if (!session) return
    const updated = await setSessionPlannedTime(session.id, time)
    setSessions((prev) => prev.map((sx) => (sx.id === updated.id ? updated : sx)))
  }

  /** Guarda las horas de un hábito SOLO para esa fecha (excepción 0015). */
  async function saveHabitDayTimes(habitId: string, day: string, times: string[]) {
    await setHabitDayTimes(userId, habitId, day, times)
    setHabitOverrides((prev) => [
      ...prev.filter((o) => !(o.habitId === habitId && o.date === day)),
      { habitId, date: day, times },
    ])
  }

  /** Quita la excepción del día: el hábito vuelve a su horario de siempre. */
  async function clearHabitOverride(habitId: string, day: string) {
    await clearHabitDayOverride(habitId, day)
    setHabitOverrides((prev) => prev.filter((o) => !(o.habitId === habitId && o.date === day)))
  }

  /** Mueve el inicio de un evento desplazando el fin el mismo delta. */
  async function saveEventStart(e: CalendarEvent, start: string) {
    const delta = timeToMinutes(start) - timeToMinutes(e.startTime as string)
    let end: string | null = e.endTime
    if (end) {
      const raw = timeToMinutes(end) + delta
      // Sin envolver a la madrugada: el rango debe seguir siendo válido.
      end = shiftedEnd(raw, start)
    }
    const updated = await updateEvent(e.id, {
      title: e.title,
      date: e.date,
      allDay: false,
      startTime: start,
      endTime: end,
      goalId: e.goalId,
      notes: e.notes,
    })
    setEvents((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
  }

  /** Hábitos del día con sus horas efectivas (para reorganizar a mano o con IA). */
  function reorganizeHabitRows(day: string): ReorganizeHabitRow[] {
    return habitsDueOn(habits, day, habitSkipSet).map((h) => ({
      habit: h,
      effective: habitWithDayTimes(h, overrideFor(h.id, day)),
      hasOverride: overrideFor(h.id, day) !== null,
    }))
  }

  /** Sesiones abiertas y eventos con hora: lo que se puede mover en un día. */
  const movableSessions = (day: string) => daySessions(day).filter((s) => !CLOSED_STATES.includes(s.state))
  const timedEvents = (day: string) => (eventsByDate.get(day) ?? []).filter((e) => !e.allDay && e.startTime)

  /** Cómo "Organizar con IA" escribe en la agenda (y cómo deshace). */
  function dayExecutors(day: string): DayOpExecutors {
    const setPlanned = async (sessionId: string, time: string | null) => {
      const updated = await setSessionPlannedTime(sessionId, time)
      setSessions((prev) => prev.map((sx) => (sx.id === updated.id ? updated : sx)))
    }
    return {
      createEvent: async (op) => {
        const ev = await createEvent(userId, {
          title: op.title,
          date: day,
          allDay: false,
          startTime: op.start,
          endTime: op.end,
          goalId: null,
          notes: null,
          area: op.area,
        })
        setEvents((prev) => [...prev, ev])
        return ev.id
      },
      createSession: async (op) => {
        const created = await createSpontaneousSession(userId, op.goalId, day, {
          targetKind: 'time',
          targetValue: op.durationMin,
          unit: null,
          plannedTime: op.start,
        })
        setSessions((prev) => [...prev, created])
        return created.id
      },
      createTask: async (op) => {
        const created = await createTaskRow(userId, {
          title: op.title,
          planDate: op.scope === 'week' ? null : day,
          weekStart: startOfWeek(day),
          startTime: op.scope === 'week' ? null : (op.start ?? null),
          durationMin: op.durationMin,
          dueDate: op.due,
          area: op.area,
        })
        setTasks((prev) => [...prev, created])
        return created.id
      },
      scheduleTask: async (op) => {
        const updated = await updateTask(op.taskId, { planDate: day, startTime: op.start })
        setTasks((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
      },
      unscheduleTask: async (taskId, weekStart) => {
        const updated = await updateTask(taskId, { planDate: null, weekStart })
        setTasks((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
      },
      moveEvent: async (op) => {
        const e = events.find((x) => x.id === op.eventId)
        if (!e) throw new Error('event_not_found')
        const updated = await updateEvent(e.id, {
          title: e.title,
          date: e.date,
          allDay: false,
          startTime: op.start,
          endTime: op.end,
          goalId: e.goalId,
          notes: e.notes,
        })
        setEvents((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
      },
      moveSession: async (op) => {
        const known = plannedSessionIds.current.get(op.sessionKey)
        if (known) return setPlanned(known, op.start)
        const it = daySessions(day).find((x) => x.key === op.sessionKey)
        const session = it ? await materializeSession(it, day) : null
        if (!session) throw new Error('session_not_found')
        plannedSessionIds.current.set(op.sessionKey, session.id)
        await setPlanned(session.id, op.start)
      },
      moveHabit: (op) =>
        op.times.length > 0 ? saveHabitDayTimes(op.habitId, day, op.times) : clearHabitOverride(op.habitId, day),
      deleteEvent: async (id) => {
        await deleteEvent(id)
        setEvents((prev) => prev.filter((x) => x.id !== id))
      },
      deleteSession: async (id) => {
        await deleteSession(id)
        setSessions((prev) => prev.filter((x) => x.id !== id))
      },
      deleteTask: async (id) => {
        await deleteTask(id)
        setTasks((prev) => prev.filter((x) => x.id !== id))
      },
    }
  }

  /** Toca un hueco libre → editor "Con horario" prellenado al inicio del hueco. */
  /** Hueco tocado: si hay tareas de la semana que caben, se ofrecen; si no, el formulario de siempre. */
  function openGap(day: string, startMin: number, endMin: number) {
    const suggestions = gapSuggestions(tasks, startOfWeek(day), endMin - startMin)
    if (suggestions.length === 0) planGap(day, startMin, endMin)
    else setGapPick({ day, startMin, endMin, suggestions })
  }

  async function saveCaptured(c: CapturedTask) {
    const created = await createTaskRow(userId, c)
    setTasks((prev) => [...prev, created])
    setCapture(null)
    if (c.planDate) toast('Tarea anotada.', 'success')
    else toast(c.weekStart === startOfWeek(today) ? 'Anotada para esta semana.' : 'Anotada para esa semana.', 'success')
  }

  /** Pone una tarea de la semana en un día (y una hora, si viene de un hueco), con "Deshacer". */
  function placeTask(task: Task, day: string, startTime: string | null) {
    const patch = { planDate: day, startTime }
    const undo = undoPatch(task, patch)
    void changeTask(task, patch, () => updateTask(task.id, patch), 'No se pudo mover la tarea.')
    toast(startTime ? `Lista a las ${formatTime12(startTime)}.` : 'Tarea puesta en el día.', 'default', {
      action: {
        label: 'Deshacer',
        onAction: () => void changeTask({ ...task, ...patch }, undo, () => updateTask(task.id, undo), 'No se pudo deshacer.'),
      },
    })
  }

  /** Soltar una tarea arrastrada en un día, una hora, "Sin hora" o la bandeja. */
  function dropTask(id: string, target: string) {
    const task = tasks.find((t) => t.id === id)
    const patch = task ? dropPatch(task, target, today, week[0]) : null
    if (!task || !patch) return
    if (patch.planDate !== null && patch.planDate < today) {
      toast('Ese día ya pasó: elige hoy o uno siguiente.')
      return
    }
    const undo = undoPatch(task, patch)
    void changeTask(task, patch, () => updateTask(task.id, patch), 'No se pudo mover la tarea.')
    toast(patch.planDate === null ? 'Volvió a "Sin día".' : 'Tarea movida.', 'default', {
      action: {
        label: 'Deshacer',
        onAction: () => void changeTask({ ...task, ...patch }, undo, () => updateTask(task.id, undo), 'No se pudo deshacer.'),
      },
    })
  }
  const { handleProps: taskDragHandle } = useTaskDrag(dropTask)

  function planGap(day: string, gapStartMin: number, gapEndMin: number) {
    const start = Math.ceil(gapStartMin / 5) * 5 // al múltiplo de 5 min siguiente
    // +1 h sin pasarse del hueco ni envolver a la madrugada siguiente.
    const end = Math.min(start + 60, gapEndMin, 24 * 60 - 1)
    setEditing({
      event: null,
      date: day,
      presetStart: minutesToTime(start),
      presetEnd: minutesToTime(end),
    })
  }

  /** Quick-add de la hoja de bloque: crea el evento ya vinculado a la meta. */
  async function quickAddPlanItem(
    goalId: string,
    date: string,
    title: string,
    time: string | null,
  ) {
    const created = await createEvent(userId, {
      title,
      date,
      allDay: !time,
      startTime: time,
      endTime: null,
      goalId,
      notes: null,
    })
    setEvents((prev) => [...prev, created].filter((e) => e.date >= from && e.date <= to))
  }

  async function removeEditingEvent() {
    const current = editing?.event
    if (!current) return
    await deleteEvent(current.id)
    setEvents((prev) => prev.filter((e) => e.id !== current.id))
    setEditing(null)
    toastUndo('Evento borrado.', async () => {
      const back = await restoreEvent(current)
      setEvents((prev) => [...prev, back])
    })
  }

  // Orientación temporal del día seleccionado (vista día y panel de día del mes):
  // deja claro si estás mirando el pasado (lo que hiciste) o el futuro (planificar).
  const dayContextBanner = selected !== today && (
    <DayContextBanner past={selected < today} onToday={goToday} />
  )

  const headerTitle = rangeTitle(view, selected, week, anchor)

  const dayProps = (day: string) => ({
    day,
    sessions: daySessions(day),
    habits: dayHabitRows(day),
    events: eventsByDate.get(day) ?? [],
    tasks: tasks.filter((t) => t.planDate === day && t.source === 'user' && t.status !== 'postponed'),
    deadlines: deadlinesByDate.get(day) ?? [],
    goalById,
    onSession: (it: DayAgendaSession) => handleSession(it, day),
    onHabit: (it: DayHabitRowItem) => void toggleHabitRow(it, day),
    onOpenEvent: (e: CalendarEvent) => setEditing({ event: e, date: e.date }),
    onToggleEvent: (e: CalendarEvent) => void toggleEventDone(e),
    onOpenTask: (t: Task) => setOpenTaskId(t.id),
    onToggleTask: toggleTask,
    dragHandle: weekTasksAvailable ? taskDragHandle : undefined,
    onGoal: (g: Goal) => navigate(`/metas/${g.id}`),
    onPlanAt: day >= today ? (s: number, e: number) => openGap(day, s, e) : undefined,
    now: day === today ? now : undefined,
  })

  return (
    <div className="screen">
      <header className="screen__header ag-hdr">
        <div>
          <p className="muted small">Tu agenda</p>
          <h1 className="screen__title">{headerTitle}</h1>
        </div>
        <div className="row row--sm ag-hdr__actions">
          {selected >= today && (
            <button
              type="button"
              className="btn btn--ai btn--sm ag-hdr__ai"
              data-tour="ia-entry"
              onClick={() => setOrganizing(selected)}
              aria-label="Organizar con IA"
              title="Organizar con IA"
            >
              <IconSparkle size={16} /> IA
            </button>
          )}
          {selected >= today && (
            <button
              className="iconbtn iconbtn--sm"
              onClick={() => setReorganizing(selected)}
              aria-label="Reorganizar el día"
              title="Reorganizar el día"
            >
              <IconPencil size={16} />
            </button>
          )}
          <button
            type="button"
            className="btn btn--primary btn--sm screen__add"
            onClick={() => setAdding(selected)}
            aria-label="Agregar a la agenda"
          >
            <IconPlus size={18} /> Agregar
          </button>
        </div>
      </header>

      <div className="row row--between ag-nav" style={{ marginBottom: 'var(--s4)' }}>
        <div className="row row--sm">
          <button className="iconbtn" onClick={() => shift(-1)} aria-label="Anterior">
            <IconBack />
          </button>
          <button className="btn btn--subtle btn--sm" onClick={goToday}>
            Hoy
          </button>
          <button className="iconbtn" onClick={() => shift(1)} aria-label="Siguiente">
            <IconChevronRight size={24} />
          </button>
        </div>
        <fieldset className="seg ag-views" aria-label="Vista del calendario">
          {(['day', 'week', 'month'] as const).map((v) => (
            <button
              key={v}
              className={`seg__btn${view === v ? ' seg__btn--active' : ''}`}
              aria-pressed={view === v}
              onClick={() => changeView(v)}
            >
              {VIEW_LABELS[v]}
            </button>
          ))}
        </fieldset>
      </div>

      {error && <LoadError message={error} onRetry={reload} />}

      {!ready && !error && view !== 'month' && <SkeletonList rows={4} />}
      {view === 'month' && (
        <div className="cal-month">
          <div className="cal-month__grid">
            <div className="cal-grid" style={{ marginBottom: 'var(--s2)' }}>
              {WEEKDAY_ABBR.map((w) => (
                <div key={w} className="cal-dow">
                  {w}
                </div>
              ))}
            </div>
            <div className="cal-grid">
              {grid.flat().map((day) => {
                const evs = ready ? (eventsByDate.get(day) ?? []) : []
                const cls = ['cal-cell']
                if (!inSameMonth(day, anchor)) cls.push('cal-cell--out')
                if (isToday(day)) cls.push('cal-cell--today')
                if (day === selected) cls.push('cal-cell--selected')
                const deadlines = deadlinesByDate.get(day) ?? []
                const sessionCount = ready ? daySessions(day).length : 0
                const hasOther = evs.length > 0 || habitsDueOn(habits, day, habitSkipSet).length > 0
                const dots = monthDots({ sessions: sessionCount, deadline: deadlines[0]?.area ?? null })
                return (
                  <button
                    key={day}
                    className={cls.join(' ')}
                    onClick={() => selectDay(day)}
                    aria-pressed={day === selected}
                    aria-current={isToday(day) ? 'date' : undefined}
                    aria-label={`${formatWeekday(day)}${isToday(day) ? ', hoy' : ''}${
                      deadlines.length > 0 ? ', fecha objetivo' : ''
                    }${sessionCount > 0 || hasOther ? ', con cosas agendadas' : ''}`}
                  >
                    <span className="cal-cell__num">{dayOfMonth(day)}</span>
                    <span className="cal-cell__dots" aria-hidden="true">
                      {dots.map((d) => (
                        <span
                          key={d.key}
                          className={`cal-dot cal-dot--${d.kind}`}
                          style={d.area ? nicheAccent(d.area) : undefined}
                        />
                      ))}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
          <div className="cal-month__day stack">
            {dayContextBanner}
            <p className={`cal-day__label${isToday(selected) ? ' cal-day__label--today' : ''}`}>
              {formatWeekday(selected)}
              {isToday(selected) && <span className="ag-today">Hoy</span>}
            </p>
            {ready && <DayAgenda {...dayProps(selected)} />}
            {!ready && !error && <SkeletonList rows={3} />}
          </div>
        </div>
      )}
      {ready && view === 'week' && (
        <div className="stack cal-week">
          {weekTray.length > 0 && week[6] >= today && (
            <button type="button" className="btn btn--ai btn--sm wk-plan-ai" onClick={() => setPlanningWeek(true)}>
              <IconSparkle size={16} /> Repartir con IA
            </button>
          )}
          <WeekTray
            tasks={weekTray}
            load={weekLoad(weekTray, week[0])}
            week={week}
            today={today}
            onAssign={assignTaskDay}
            onOpen={(t) => setOpenTaskId(t.id)}
            onAdd={
              weekTasksAvailable && week[6] >= today
                ? () => setCapture({ day: week.includes(today) ? today : week[0], scope: 'week' })
                : undefined
            }
            dragHandle={taskDragHandle}
          />
          {week.map((day) => {
            const props = dayProps(day)
            return (
              <WeekDay
                key={day}
                day={day}
                summary={weekDaySummary({
                  day,
                  today,
                  sessions: props.sessions,
                  habits: props.habits,
                  events: props.events,
                  deadlines: props.deadlines,
                  tasks: props.tasks,
                })}
                defaultOpen={desktop || day === today}
                selected={day === selected}
                onSelect={(d) => selectDay(d)}
              >
                <DayAgenda {...props} />
              </WeekDay>
            )
          })}
        </div>
      )}
      {ready && view === 'day' && (
        <div className="stack">
          {dayContextBanner}
          <DayAgenda {...dayProps(selected)} />
        </div>
      )}

      {openTask && (
        <TaskSheet
          task={openTask}
          today={today}
          weekAvailable={weekTasksAvailable}
          onSave={(patch) => saveTask(openTask, patch)}
          onToggleDone={() => {
            setOpenTaskId(null)
            toggleTask(openTask)
          }}
          onDelete={() => void removeTask(openTask)}
          onClose={() => setOpenTaskId(null)}
        />
      )}

      {timeSheet && (
        <TimeSheet
          goal={timeSheet.goal}
          block={timeSheet.block}
          session={timeSheet.session}
          multi={timeSheet.block !== null && goalBlocksOf(timeSheet.goal.id).length > 1}
          suggested={suggestedTime}
          onClose={() => setTimeSheet(null)}
          onSave={(t, scope) => void saveSessionTime(t, scope)}
          onDelete={timeSheet.session && !timeSheet.block ? () => void removeSession() : undefined}
        />
      )}

      {blockSheet &&
        (() => {
          // La hoja se deriva del estado vivo: los checks y el quick-add se
          // reflejan al instante; si la sesión desaparece, la hoja se cierra sola.
          const list = daySessions(blockSheet.day)
          const it = list.find((s) => s.key === blockSheet.sessionKey)
          if (!it) return null
          const { nested } = assignEventsToSessions(
            list.map((s) => ({
              key: s.key,
              goalId: s.goal.id,
              start: s.span.start,
              end: s.span.end,
            })),
            eventsByDate.get(blockSheet.day) ?? [],
          )
          return (
            <BlockSheet
              key={blockSheet.sessionKey}
              it={it}
              sub={nested.get(it.key) ?? []}
              onClose={() => setBlockSheet(null)}
              onToggleEvent={(e) => void toggleEventDone(e)}
              onOpenEvent={(e) => {
                setBlockSheet(null)
                setEditing({ event: e, date: e.date })
              }}
              onQuickAdd={async (title, time) => {
                try {
                  await quickAddPlanItem(it.goal.id, blockSheet.day, title, time)
                } catch (err) {
                  toast(friendlyError(err, 'No se pudo agregar al plan.'), 'warning')
                  throw err
                }
              }}
              onOpenSession={(s) => {
                setBlockSheet(null)
                navigate(`/sesion/${s.id}`)
              }}
              onSetTime={() => {
                setBlockSheet(null)
                setTimeSheet({ goal: it.goal, block: it.block, session: it.session })
              }}
              editSection={
                it.block && (
                  <BlockEditSection
                    block={it.block}
                    goalBlocks={goalBlocksOf(it.goal.id)}
                    state={it.state}
                    day={blockSheet.day}
                    onSaveDays={(weekdays) => saveBlockDays(it, weekdays)}
                    onSaveValue={(value, scope) => saveBlockValue(it, value, scope)}
                    onSkip={() => skipDay(it, blockSheet.day)}
                    onUnskip={() => unskipDay(it)}
                    onRemoveFromAgenda={() => removeFromAgenda(it)}
                  />
                )
              }
            />
          )
        })()}

      {planningWeek && (
        <WeekPlannerSheet
          today={today}
          tasks={weekTray}
          days={week
            .filter((d) => d >= today)
            .map((d) =>
              weekPlanDay(
                d,
                buildDayPlannerContext({
                  sessions: daySessions(d),
                  habitRows: reorganizeHabitRows(d),
                  events: timedEvents(d),
                  tasks: tasks.filter((t) => t.planDate === d),
                }).items,
                d === today ? now.getHours() * 60 + now.getMinutes() : null,
              ),
            )}
          onAssign={async (task, date) => {
            const updated = await updateTask(task.id, { planDate: date })
            setTasks((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
          }}
          onUnassign={async (task) => {
            const updated = await updateTask(task.id, { planDate: null, weekStart: task.weekStart ?? week[0] })
            setTasks((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
          }}
          onClose={() => setPlanningWeek(false)}
        />
      )}

      {organizing &&
        ready &&
        (() => {
          const day = organizing
          const ctx = buildDayPlannerContext({
            sessions: movableSessions(day),
            habitRows: reorganizeHabitRows(day),
            events: timedEvents(day),
            tasks: tasks.filter((t) => t.planDate === day),
          })
          return (
            <DayPlannerSheet
              key={day}
              day={day}
              nowMin={day === today ? now.getHours() * 60 + now.getMinutes() : null}
              baseItems={ctx.items}
              habits={ctx.habits}
              goals={goals.filter((g) => g.status === 'active').map((g) => ({ id: g.id, title: g.title }))}
              week={weekTasksForAi(sortForWeek(unscheduled(tasks, startOfWeek(day))))}
              executors={dayExecutors(day)}
              onClose={() => {
                setOrganizing(null)
                // Sin ?organizar=1: recargar o volver no reabre la hoja.
                if (params.get('organizar')) navigate(`/calendario?d=${day}`, { replace: true })
              }}
              onManual={() => {
                setOrganizing(null)
                setReorganizing(day)
              }}
            />
          )
        })()}

      {reorganizing &&
        (() => {
          const day = reorganizing
          return (
            <ReorganizeSheet
              key={day}
              day={day}
              sessions={movableSessions(day)}
              habitRows={reorganizeHabitRows(day)}
              events={timedEvents(day)}
              onClose={() => setReorganizing(null)}
              onSessionTime={(it, time) => setDaySessionTime(it, day, time)}
              onHabitTimes={(habitId, times) => saveHabitDayTimes(habitId, day, times)}
              onClearHabit={(habitId) => clearHabitOverride(habitId, day)}
              onEventTime={(e, start) => saveEventStart(e, start)}
            />
          )
        })()}

      {planning && (
        <PlanSessionSheet
          date={planning}
          goals={activeGoals}
          onPick={(g) => void planSession(g)}
          onClose={() => setPlanning(null)}
        />
      )}

      {adding && (
        <AddSheet
          date={adding}
          canPlanSession={adding >= today && activeGoals.length > 0}
          onTask={
            adding >= today
              ? () => {
                  setAdding(null)
                  setCapture({ day: adding, scope: view === 'week' ? 'week' : 'day' })
                }
              : undefined
          }
          onEvent={() => {
            const day = adding
            setAdding(null)
            setEditing({ event: null, date: day })
          }}
          onSession={() => {
            const day = adding
            setAdding(null)
            setPlanning(day)
          }}
          onClose={() => setAdding(null)}
          weekTasks={adding >= today ? sortForWeek(unscheduled(tasks, startOfWeek(adding))).slice(0, 5) : []}
          onPickTask={(t) => {
            const day = adding
            setAdding(null)
            placeTask(t, day, null)
          }}
        />
      )}

      {capture && (
        <TaskCapture
          today={today}
          day={capture.day}
          initialScope={capture.scope}
          weekAvailable={weekTasksAvailable}
          onSave={saveCaptured}
          onClose={() => setCapture(null)}
        />
      )}

      {gapPick && (
        <GapSheet
          day={gapPick.day}
          startMin={gapPick.startMin}
          endMin={gapPick.endMin}
          suggestions={gapPick.suggestions}
          onPick={(t) => {
            setGapPick(null)
            placeTask(t, gapPick.day, minutesToTime(Math.ceil(gapPick.startMin / 15) * 15))
          }}
          onNew={() => {
            setGapPick(null)
            planGap(gapPick.day, gapPick.startMin, gapPick.endMin)
          }}
          onClose={() => setGapPick(null)}
        />
      )}

      {editing && (
        <EventEditor
          key={editing.event?.id ?? `new-${editing.date}`}
          initial={editing.event}
          date={editing.date}
          goals={activeGoals}
          suggested={suggestedTime}
          presetStart={editing.presetStart}
          presetEnd={editing.presetEnd}
          onClose={() => setEditing(null)}
          onSubmit={submitEvent}
          onDelete={removeEditingEvent}
        />
      )}
    </div>
  )
}

/** Tag de estado de sesión; el "hecha" celebra con el check en verde. */
function SessionStateTag({ state }: Readonly<{ state: DayAgendaSession['state'] }>) {
  return (
    <span className={`tag${state === 'done' ? ' tag--done' : ''}`}>
      {state === 'done' && <IconCheck size={11} />} {sessionStateLabel(state)}
    </span>
  )
}

/** Fila de la sub-checklist de un bloque (la lista y la hoja la comparten). */
function EventSubRow({
  e,
  onOpen,
  onToggle,
}: Readonly<{
  e: CalendarEvent
  onOpen: (e: CalendarEvent) => void
  onToggle: (e: CalendarEvent) => void
}>) {
  return (
    <li className={`ev-sub${e.doneAt ? ' ev-sub--done' : ''}`}>
      <EventCheck event={e} onToggle={() => onToggle(e)} />
      <span className="ev-sub__time">
        {!e.allDay && e.startTime ? formatTime12(e.startTime) : '—'}
      </span>
      <button type="button" className="ev-sub__title" onClick={() => onOpen(e)}>
        {e.title}
      </button>
    </li>
  )
}

/**
 * Hoja de un bloque de sesión: el plan del bloque (checklist de eventos de la
 * meta), un quick-add para sumarle cosas sin abrir el editor completo, y la
 * acción principal según el estado (cronómetro, detalle o fijar la hora).
 */
function BlockSheet({
  it,
  sub,
  onClose,
  onToggleEvent,
  onOpenEvent,
  onQuickAdd,
  onOpenSession,
  onSetTime,
  editSection,
}: Readonly<{
  it: DayAgendaSession
  sub: CalendarEvent[]
  onClose: () => void
  onToggleEvent: (e: CalendarEvent) => void
  onOpenEvent: (e: CalendarEvent) => void
  onQuickAdd: (title: string, time: string | null) => Promise<void>
  onOpenSession: (s: Session) => void
  onSetTime: () => void
  /** Días, duración, saltar y sacar de la agenda (solo bloques recurrentes). */
  editSection?: ReactNode
}>) {
  const [title, setTitle] = useState('')
  const [time, setTime] = useState('')
  const [adding, setAdding] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const isClosed = CLOSED_STATES.includes(it.state)
  const showState = it.state !== 'pending' && it.state !== 'projected'
  const openToday = isOpenToday(it)

  async function submitQuickAdd(e: FormEvent) {
    e.preventDefault()
    const clean = title.trim()
    if (!clean || adding) return
    setAdding(true)
    try {
      await onQuickAdd(clean, time || null)
      setTitle('')
      setTime('')
    } catch {
      // Ya lo avisó quien guarda; aquí solo importa no borrar lo escrito.
    } finally {
      setAdding(false)
      // El foco se queda en el input: meter cinco cosas seguidas debe fluir.
      inputRef.current?.focus()
    }
  }

  return (
    <Sheet onClose={onClose} label={it.goal.title} style={goalAccent(it.goal)}>
      {(close) => (
        <>
          <div className="row row--between">
            <h2 style={{ fontSize: 'var(--fs-lg)' }}>{it.goal.title}</h2>
            <button type="button" className="iconbtn iconbtn--sm" onClick={close} aria-label="Cerrar">
              <IconClose />
            </button>
          </div>
          <p className="small muted bsheet__when">
            {it.span.start ? `${rangeLabel(it.span.start, it.span.end)} · ` : ''}
            {it.targetLabel}
            {showState && <SessionStateTag state={it.state} />}
          </p>

          <div className="stack stack--sm">
            {sub.length > 0 && (
              <ul className="ev__sublist bsheet__list">
                {sub.map((e) => (
                  <EventSubRow key={e.id} e={e} onOpen={onOpenEvent} onToggle={onToggleEvent} />
                ))}
              </ul>
            )}
            <form className="bsheet__add" onSubmit={(e) => void submitQuickAdd(e)}>
              <input
                ref={inputRef}
                className="input"
                placeholder="Agregar al plan…"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={200}
                autoCapitalize="sentences"
                autoCorrect="on"
                enterKeyHint="done"
              />
              <input
                className="input bsheet__add-time"
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                aria-label="Hora (opcional)"
              />
              <button
                type="submit"
                className="iconbtn"
                disabled={!title.trim() || adding}
                aria-label="Agregar al plan"
              >
                <IconPlus size={18} />
              </button>
            </form>
          </div>

          {it.session ? (
            <button
              className="btn btn--primary btn--block"
              onClick={() => onOpenSession(it.session as Session)}
            >
              {openSessionLabel(openToday, it.session.status)}
            </button>
          ) : (
            <button className="btn btn--primary btn--block" onClick={onSetTime}>
              Fijar la hora
            </button>
          )}
          {it.session && !isClosed && (
            <button className="btn btn--ghost btn--block" onClick={onSetTime}>
              Cambiar la hora
            </button>
          )}
          {editSection}
        </>
      )}
    </Sheet>
  )
}

/** Una fila de hábito en la hoja de reorganizar: el base y el efectivo del día. */
interface ReorganizeHabitRow {
  habit: Habit
  effective: Habit
  hasOverride: boolean
}

/**
 * Hoja "Reorganizar el día": cambia con clicks las horas de sesiones, hábitos
 * y eventos SOLO de esa fecha. Las sesiones usan su hora planificada (las
 * proyectadas se materializan), los hábitos guardan una excepción (0015) y
 * los eventos se desplazan completos. La rutina de siempre no se toca.
 */
function ReorganizeSheet({
  day,
  sessions,
  habitRows,
  events,
  onClose,
  onSessionTime,
  onHabitTimes,
  onClearHabit,
  onEventTime,
}: Readonly<{
  day: string
  sessions: DayAgendaSession[]
  habitRows: ReorganizeHabitRow[]
  events: CalendarEvent[]
  onClose: () => void
  onSessionTime: (it: DayAgendaSession, time: string | null) => Promise<void>
  onHabitTimes: (habitId: string, times: string[]) => Promise<void>
  onClearHabit: (habitId: string) => Promise<void>
  onEventTime: (e: CalendarEvent, start: string) => Promise<void>
}>) {
  const { toast } = useToast()
  const [sessionDrafts, setSessionDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(sessions.map((s) => [s.key, s.time ?? ''])),
  )
  const [habitDrafts, setHabitDrafts] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(
      habitRows.map((r) => [
        r.habit.id,
        r.effective.times && r.effective.times.length > 0 ? [...r.effective.times] : [''],
      ]),
    ),
  )
  /** Cambia la hora de la repetición i de un hábito en el borrador. */
  const setDraftTime = (habitId: string, drafts: string[], i: number, value: string) =>
    setHabitDrafts((prev) => ({ ...prev, [habitId]: drafts.map((x, j) => (j === i ? value : x)) }))
  const [eventDrafts, setEventDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(events.map((e) => [e.id, e.startTime ?? ''])),
  )
  const [saving, setSaving] = useState(false)

  const empty = sessions.length === 0 && habitRows.length === 0 && events.length === 0

  const sessionChanged = (s: DayAgendaSession) => (sessionDrafts[s.key] ?? '') !== (s.time ?? '')
  /** Horas finales del hábito: un input vacío conserva su hora original. */
  const habitTimesOf = (r: ReorganizeHabitRow): string[] => {
    const base = r.effective.times ?? []
    const draft = habitDrafts[r.habit.id] ?? []
    if (base.length === 0) {
      const t = draft[0] ?? ''
      return t ? [t] : []
    }
    return base.map((orig, i) => draft[i] || orig)
  }
  const habitChanged = (r: ReorganizeHabitRow) => {
    // Horas "HH:MM": el orden de texto coincide con el cronológico.
    const base = [...(r.effective.times ?? [])].sort((a, b) => a.localeCompare(b))
    const next = [...habitTimesOf(r)].sort((a, b) => a.localeCompare(b))
    return base.join(',') !== next.join(',')
  }
  const eventChanged = (e: CalendarEvent) =>
    Boolean(eventDrafts[e.id]) && eventDrafts[e.id] !== e.startTime

  const dirty =
    sessions.some(sessionChanged) || habitRows.some(habitChanged) || events.some(eventChanged)

  const { guard, prompt } = useDiscardGuard(dirty && !saving)

  /**
   * Aplica solo lo modificado, en secuencia. Al primer error se detiene: el
   * de migración pendiente (`missing-column`) muestra SU mensaje una vez; los
   * demás, el genérico. La hoja solo se cierra si todo salió (y se va animada:
   * guardar no desmonta la hoja, el cierre es nuestro).
   */
  async function save(close: () => void) {
    if (saving || !dirty) return
    setSaving(true)
    try {
      for (const s of sessions) {
        if (!sessionChanged(s)) continue
        await onSessionTime(s, sessionDrafts[s.key] || null)
      }
      for (const r of habitRows) {
        if (!habitChanged(r)) continue
        await onHabitTimes(r.habit.id, habitTimesOf(r))
      }
      for (const e of events) {
        if (!eventChanged(e)) continue
        await onEventTime(e, eventDrafts[e.id])
      }
      toast('Día reorganizado.', 'success')
      close()
    } catch (err) {
      const code = (err as Error & { code?: string }).code
      toast(
        code === 'missing-column' ? (err as Error).message : 'No se pudo reorganizar el día.',
      )
    } finally {
      setSaving(false)
    }
  }

  async function clearOverride(r: ReorganizeHabitRow) {
    try {
      await onClearHabit(r.habit.id)
      // El borrador vuelve a las horas de SIEMPRE (las del hábito base).
      setHabitDrafts((prev) => ({
        ...prev,
        [r.habit.id]:
          r.habit.times && r.habit.times.length > 0 ? [...r.habit.times] : [''],
      }))
      toast('Volvió a su horario de siempre.', 'success')
    } catch {
      toast('No se pudo quitar la excepción.')
    }
  }

  return (
    <Sheet onClose={onClose} label={`Reorganizar el ${formatWeekdayInline(day)}`} guard={guard}>
      {(close, forceClose) => (
        <>
          <div className="row row--between">
            <h2 style={{ fontSize: 'var(--fs-lg)' }}>Reorganizar el {formatWeekdayInline(day)}</h2>
            <button type="button" className="iconbtn iconbtn--sm" onClick={close} aria-label="Cerrar">
              <IconClose />
            </button>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            Cambia las horas SOLO de este día. Tu rutina de siempre no se toca.
          </p>

          {empty && <p className="faint small">Nada con hora que reorganizar este día.</p>}

          {sessions.length > 0 && (
            <div className="stack stack--sm">
              <p className="reorg-kicker">Sesiones</p>
              {sessions.map((s) => (
                <div key={s.key} className="reorg-row" style={goalAccent(s.goal)}>
                  <span className="reorg-row__icon">
                    <NicheIcon area={s.goal.area} size={14} />
                  </span>
                  <span className="reorg-row__label">{s.goal.title}</span>
                  <input
                    className="input reorg-row__time"
                    type="time"
                    value={sessionDrafts[s.key] ?? ''}
                    onChange={(e) =>
                      setSessionDrafts((prev) => ({ ...prev, [s.key]: e.target.value }))
                    }
                    aria-label={`Hora de la sesión de ${s.goal.title}`}
                  />
                </div>
              ))}
            </div>
          )}

          {habitRows.length > 0 && (
            <div className="stack stack--sm">
              <p className="reorg-kicker">Hábitos</p>
              {habitRows.map((r) => {
                const drafts = habitDrafts[r.habit.id] ?? ['']
                return (
                  <div key={r.habit.id} className="reorg-habit" style={nicheAccent(r.habit.area)}>
                    {drafts.map((t, i) => (
                      <div key={i} className="reorg-row">
                        <span className="reorg-row__icon">
                          {i === 0 && <NicheIcon area={r.habit.area} size={14} />}
                        </span>
                        <span className="reorg-row__label">
                          {i === 0 ? (
                            r.habit.title
                          ) : (
                            <span className="faint">Repetición {i + 1}</span>
                          )}
                        </span>
                        <input
                          className="input reorg-row__time"
                          type="time"
                          value={t}
                          onChange={(e) => setDraftTime(r.habit.id, drafts, i, e.target.value)}
                          aria-label={`Hora de ${r.habit.title}${
                            drafts.length > 1 ? `, repetición ${i + 1}` : ''
                          }`}
                        />
                      </div>
                    ))}
                    {r.hasOverride && (
                      <button
                        type="button"
                        className="btn--link reorg-clear"
                        onClick={() => void clearOverride(r)}
                      >
                        Volver a su horario de siempre
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {events.length > 0 && (
            <div className="stack stack--sm">
              <p className="reorg-kicker">Eventos</p>
              {events.map((e) => (
                <div key={e.id} className="reorg-row">
                  <span className="reorg-row__label">{e.title}</span>
                  <input
                    className="input reorg-row__time"
                    type="time"
                    value={eventDrafts[e.id] ?? ''}
                    onChange={(ev) =>
                      setEventDrafts((prev) => ({ ...prev, [e.id]: ev.target.value }))
                    }
                    aria-label={`Hora de inicio de ${e.title}`}
                  />
                </div>
              ))}
            </div>
          )}

          {prompt(forceClose)}
          {!empty && (
            <button
              className="btn btn--primary btn--block"
              disabled={!dirty || saving}
              onClick={() => void save(forceClose)}
            >
              {saving ? 'Guardando…' : 'Guardar cambios'}
            </button>
          )}
        </>
      )}
    </Sheet>
  )
}

/** Hoja para sumar una sesión espontánea a una meta en el día elegido. */
function PlanSessionSheet({
  date,
  goals,
  onPick,
  onClose,
}: Readonly<{
  date: string
  goals: Goal[]
  onPick: (g: Goal) => void
  onClose: () => void
}>) {
  return (
    <Sheet onClose={onClose} label="¿A qué meta le sumas una sesión?">
      {(close) => (
        <>
          <div className="row row--between">
            <h2 style={{ fontSize: 'var(--fs-lg)' }}>¿A qué meta le sumas una sesión?</h2>
            <button type="button" className="iconbtn iconbtn--sm" onClick={close} aria-label="Cerrar">
              <IconClose />
            </button>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            Se agrega para el {formatWeekdayInline(date)}, además de tu compromiso.
          </p>
          <div className="stack stack--sm">
            {goals.map((g) => (
              <button
                key={g.id}
                type="button"
                className="chip"
                style={{ justifyContent: 'flex-start' }}
                onClick={() => onPick(g)}
              >
                <NicheIcon area={g.area} size={14} /> {g.title}
              </button>
            ))}
          </div>
        </>
      )}
    </Sheet>
  )
}

/** Hoja para fijar la hora de una sesión comprometida ("todos los lunes a las 19:00"). */
function TimeSheet({
  goal,
  block,
  session,
  multi,
  suggested,
  onClose,
  onSave,
  onDelete,
}: Readonly<{
  goal: Goal
  /** null = sesión espontánea de una sola fecha; presente = compromiso recurrente. */
  block: ScheduleBlock | null
  session: Session | null
  /** La meta tiene más de un bloque: al guardar se pregunta el alcance. */
  multi: boolean
  /** Hora sugerida según el momento preferido del perfil (editable). */
  suggested: string | null
  onClose: () => void
  onSave: (time: string | null, scope: EditScope) => void
  /** Solo para sesiones espontáneas: permite quitarlas. */
  onDelete?: () => void
}>) {
  const initialTime = block?.startTime ?? session?.plannedTime ?? suggested ?? ''
  const [time, setTime] = useState(initialTime)
  // "Quitar hora" con varios bloques pasa por la misma pregunta de alcance.
  const [clearing, setClearing] = useState(false)
  const target = block ?? session
  const hadTime = block ? block.startTime : session?.plannedTime
  return (
    <Sheet onClose={onClose} label="¿A qué hora te queda cómodo?">
      {(close) => (
        <>
          <div className="row row--between">
            <h2 style={{ fontSize: 'var(--fs-lg)' }}>¿A qué hora te queda cómodo?</h2>
            <button type="button" className="iconbtn iconbtn--sm" onClick={close} aria-label="Cerrar">
              <IconClose />
            </button>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            Sesión de <strong>{goal.title}</strong>
            {block ? ` · todos los ${WEEKDAY_PLURALS[block.weekday]}` : ' · solo este día'}
            {target &&
              ` · ${formatAmount(target.targetKind, target.targetValue, target.unit)}`}
          </p>
          <input
            className="input"
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            aria-label="Hora de la sesión"
          />
          {target?.targetKind === 'time' && time && (
            <p className="faint tiny" style={{ margin: 0 }} aria-live="polite">
              Quedaría {rangeLabel(time, sessionSpan(time, target.targetKind, target.targetValue).end)}
              . La duración se ajusta desde el detalle de la meta.
            </p>
          )}
          {block ? (
            <ScopeSave
              weekday={block.weekday}
              multi={multi}
              disabled={!clearing && !time}
              label={clearing ? 'Quitar hora' : `Guardar para todos los ${WEEKDAY_PLURALS[block.weekday]}`}
              onSave={(scope) => onSave(clearing ? null : time, scope)}
            />
          ) : (
            <button className="btn btn--primary btn--block" disabled={!time} onClick={() => onSave(time, 'this')}>
              Guardar la hora
            </button>
          )}
          {hadTime && !clearing && (
            <button
              className="btn btn--ghost btn--block"
              onClick={() => (block && multi ? setClearing(true) : onSave(null, 'this'))}
            >
              Quitar hora
            </button>
          )}
          {onDelete && (
            <button className="btn btn--ghost btn--block" onClick={onDelete}>
              Quitar esta sesión
            </button>
          )}
        </>
      )}
    </Sheet>
  )
}

/** Hoja inferior para crear / editar / borrar un evento. */
function EventEditor({
  initial,
  date,
  goals,
  suggested,
  presetStart,
  presetEnd,
  onClose,
  onSubmit,
  onDelete,
}: Readonly<{
  initial: CalendarEvent | null
  date: string
  goals: Goal[]
  /** Hora sugerida según el momento preferido del perfil (para prellenar horario). */
  suggested: string | null
  /** Al crear desde un hueco libre: arranca "Con horario" con estas horas. */
  presetStart?: string
  presetEnd?: string
  onClose: () => void
  onSubmit: (input: EventInput) => Promise<void>
  onDelete: () => Promise<void>
}>) {
  // Borrador a prueba de la recarga automática de la PWA: lo que escribiste
  // vuelve al reabrir el editor. Guardar, borrar o cerrar a propósito lo limpia.
  const draftKey = `${EVENT_EDIT_DRAFT_PREFIX}${initial?.id ?? 'new-' + date}`
  const [draft] = useState(() =>
    loadFormDraft<{
      title: string
      eventDate: string
      allDay: boolean
      startTime: string
      endTime: string
      goalId: string
      notes: string
      area: string | null
    }>(draftKey),
  )
  const [title, setTitle] = useState(
    typeof draft?.title === 'string' ? draft.title : (initial?.title ?? ''),
  )
  const [eventDate, setEventDate] = useState(
    typeof draft?.eventDate === 'string' ? draft.eventDate : (initial?.date ?? date),
  )
  // El preset de un hueco libre solo aplica al CREAR (initial null): arranca
  // "Con horario" con el inicio del hueco. Un borrador guardado siempre gana.
  const [allDay, setAllDay] = useState(
    typeof draft?.allDay === 'boolean' ? draft.allDay : (initial?.allDay ?? !presetStart),
  )
  const [startTime, setStartTime] = useState(
    initialTime(draft?.startTime, initial ? initial.startTime : undefined, presetStart),
  )
  const [endTime, setEndTime] = useState(initialTime(draft?.endTime, initial ? initial.endTime : undefined, presetEnd))
  const [goalId, setGoalId] = useState(
    typeof draft?.goalId === 'string' ? draft.goalId : (initial?.goalId ?? ''),
  )
  const [notes, setNotes] = useState(
    typeof draft?.notes === 'string' ? draft.notes : (initial?.notes ?? ''),
  )
  // null = sin elegir: la agenda usa un color estable por el título.
  const [area, setArea] = useState<DayArea | null>(() => {
    const saved = draft && 'area' in draft ? draft.area : (initial?.area ?? null)
    return DAY_AREAS.includes(saved as DayArea) ? (saved as DayArea) : null
  })
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const current = [title, eventDate, allDay, startTime, endTime, goalId, notes, area]
  const original = [
    initial?.title ?? '',
    initial?.date ?? date,
    initial?.allDay ?? !presetStart,
    initial ? (initial.startTime ?? '') : (presetStart ?? ''),
    initial ? (initial.endTime ?? '') : (presetEnd ?? ''),
    initial?.goalId ?? '',
    initial?.notes ?? '',
    DAY_AREAS.includes(initial?.area as DayArea) ? initial?.area : null,
  ]
  const dirty = current.some((value, i) => value !== original[i])
  const { guard, prompt } = useDiscardGuard(!saving && dirty)
  // Cerrar a propósito (✕, fondo, Escape, arrastre) tira el borrador: lo corre
  // la hoja cuando termina su animación de salida.
  function discardDraft() {
    clearFormDraft(draftKey)
    onClose()
  }

  // Sin cambios no hay borrador: abrir el editor no es escribir.
  useEffect(() => {
    if (dirty) saveFormDraft(draftKey, { title, eventDate, allDay, startTime, endTime, goalId, notes, area })
    else clearFormDraft(draftKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, eventDate, allDay, startTime, endTime, goalId, notes, area])

  /** Fija la hora de inicio y, si el fin está vacío, lo prellena a inicio + 1 h. */
  function pickStartTime(value: string) {
    setStartTime(value)
    if (value && !endTime) {
      const endMin = timeToMinutes(value) + 60
      // Sin envolver a la madrugada siguiente: el rango debe seguir siendo válido.
      setEndTime(endMin >= 24 * 60 ? '23:59' : minutesToTime(endMin))
    }
  }

  /**
   * Pasa a "Con horario". Si aún no hay hora de inicio, la prellenamos con algo
   * razonable (siempre editable): la siguiente hora en punto si el evento es hoy,
   * o la hora sugerida del perfil si existe.
   */
  function enableSchedule() {
    setAllDay(false)
    if (startTime) return
    if (eventDate === todayISO()) {
      const nextHour = Math.min(new Date().getHours() + 1, 23) * 60
      pickStartTime(minutesToTime(nextHour))
    } else if (suggested) {
      pickStartTime(suggested)
    }
  }

  // Con horario, si hay fin debe ser posterior al inicio (comparación lexicográfica
  // = cronológica para HH:MM con cero a la izquierda).
  const timeRangeInvalid =
    !allDay && startTime.length > 0 && endTime.length > 0 && endTime <= startTime
  const canSave =
    title.trim().length > 0 && (allDay || startTime.length > 0) && !timeRangeInvalid

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!canSave || saving) return
    setSaving(true)
    setErr(null)
    onSubmit({
      title: title.trim(),
      date: eventDate,
      allDay,
      startTime: allDay ? null : startTime || null,
      endTime: allDay ? null : endTime || null,
      goalId: goalId || null,
      notes: notes.trim() || null,
      // Con meta manda el color de la meta; el área solo se guarda si se eligió.
      ...(goalId || area === null ? {} : { area }),
    })
      .then(() => clearFormDraft(draftKey))
      .catch((error_: unknown) => {
        setErr(friendlyError(error_, 'No se pudo guardar.'))
        setSaving(false)
      })
  }

  function handleDelete() {
    setSaving(true)
    setErr(null)
    onDelete()
      .then(() => clearFormDraft(draftKey))
      .catch((error_: unknown) => {
        setErr(friendlyError(error_, 'No se pudo borrar.'))
        setSaving(false)
      })
  }

  return (
    <Sheet
      onClose={discardDraft}
      label={initial ? 'Editar evento' : 'Nuevo evento'}
      as="form"
      onSubmit={handleSubmit}
      guard={guard}
    >
      {(close, forceClose) => (
        <>
          <div className="row row--between">
            <h2 style={{ fontSize: 'var(--fs-lg)' }}>{initial ? 'Editar evento' : 'Nuevo evento'}</h2>
            <button type="button" className="iconbtn iconbtn--sm" onClick={close} aria-label="Cerrar">
              <IconClose />
            </button>
          </div>

          <input
            ref={focusOnMount}
            className="input"
            placeholder="¿Qué tienes? Ej: Clase de inglés"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            autoCapitalize="sentences"
            autoCorrect="on"
            enterKeyHint="done"
            inputMode="text"
          />

          <div className="field">
            <span className="field__label">Cuándo</span>
            {eventDate && <span className="muted small">{formatWeekday(eventDate)}</span>}
            <input
              className="input"
              type="date"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
            />
            <fieldset className="seg" aria-label="Tipo de evento" style={{ alignSelf: 'flex-start' }}>
              <button
                type="button"
                className={`seg__btn${allDay ? ' seg__btn--active' : ''}`}
                aria-pressed={allDay}
                onClick={() => setAllDay(true)}
              >
                Todo el día
              </button>
              <button
                type="button"
                className={`seg__btn${!allDay ? ' seg__btn--active' : ''}`}
                aria-pressed={!allDay}
                onClick={enableSchedule}
              >
                Con horario
              </button>
            </fieldset>
            {!allDay && (
              <>
                <div className="row">
                  <input
                    className="input"
                    type="time"
                    value={startTime}
                    onChange={(e) => pickStartTime(e.target.value)}
                    aria-label="Hora de inicio"
                  />
                  <span className="faint">a</span>
                  <input
                    className="input"
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    aria-label="Hora de fin"
                  />
                </div>
                {timeRangeInvalid && (
                  <p className="alert alert--error" role="alert" style={{ marginTop: 'var(--s2)' }}>
                    La hora de fin tiene que ser posterior a la de inicio.
                  </p>
                )}
              </>
            )}
          </div>

          {goals.length > 0 && (
            <div className="field">
              <span className="field__label">¿Es para una meta?</span>
              <span className="field__hint">
                Opcional. Vincularlo suma a lo agendado de esa meta.
              </span>
              <select className="input" value={goalId} onChange={(e) => setGoalId(e.target.value)}>
                <option value="">Sin meta</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!goalId && <AreaColorPicker title={title} value={area} onChange={setArea} />}

          <div className="field">
            <span className="field__label">Notas</span>
            <textarea
              className="textarea"
              placeholder="Detalles, lugar, link… (opcional)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              autoCapitalize="sentences"
              autoCorrect="on"
              enterKeyHint="enter"
            />
          </div>

          {err && <div className="alert alert--error">{err}</div>}

          {prompt(forceClose)}
          <button className="btn btn--primary btn--block" type="submit" disabled={!canSave || saving}>
            {eventSaveLabel(saving, initial !== null)}
          </button>
          {initial && (
            <button
              type="button"
              className="btn btn--danger btn--block"
              onClick={handleDelete}
              disabled={saving}
            >
              Borrar evento
            </button>
          )}
        </>
      )}
    </Sheet>
  )
}
