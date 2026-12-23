import type { Goal } from '@/lib/types'
import { daysUntil, todayISO } from '@/lib/date'
import { getTemplate } from '@/domain/templates'

/**
 * Mecanismo G — Plan del día automático.
 *
 * Todas las funciones son puras (sin I/O): reciben metas + tareas existentes y
 * devuelven qué acciones derivadas de metas faltan para hoy. Esto las hace
 * fáciles de testear y mantiene la lógica de negocio fuera de la UI y la BD.
 *
 * El plan respeta el orden de prioridad del documento:
 *   1) lo que el usuario quiere hacer (tareas source='user', ya persistidas),
 *   2) una acción por cada meta activa que "toca" hoy según su cadencia,
 *   3) el botón "no sé qué hacer, proponé vos" fuerza una acción por meta.
 */

export interface ForgottenGoal {
  goal: Goal
  /** Días sin avances (desde la última acción hecha, o desde que se creó). */
  days: number
}

/**
 * Recomendación continua (5.2): detecta la meta activa más "olvidada" para
 * preguntarle al usuario, amablemente, si sigue vigente. Una meta está olvidada
 * si no tuvo una acción hecha en >=5 días (o nunca y se creó hace >=3 días).
 * Solo considera metas con agenda (`scheduledGoalIds`). Excluye metas que ya tienen una acción hoy (no molestar con lo que ya está en
 * el plan). Devuelve la más estancada, o null.
 */
export function findForgottenGoal(
  goals: Goal[],
  lastDoneByGoalId: Map<string, string>,
  excludeGoalIds: Set<string>,
  scheduledGoalIds: Set<string>,
  now: Date = new Date(),
): ForgottenGoal | null {
  const hasTaskToday = excludeGoalIds
  // Diferencia en días-calendario (evita el off-by-one de mezclar hora local y UTC).
  const daysSince = (iso: string) => daysUntil(todayISO(now), todayISO(new Date(iso)))

  let worst: ForgottenGoal | null = null
  for (const goal of goals) {
    if (goal.status !== 'active') continue
    if (hasTaskToday.has(goal.id)) continue
    // Sin agenda no hay sesiones que se "olviden": la meta ya vive fijada en Hoy.
    if (!scheduledGoalIds.has(goal.id)) continue
    const last = lastDoneByGoalId.get(goal.id)
    const days = last ? daysSince(last) : daysSince(goal.createdAt)
    const stale = last ? days >= 5 : days >= 3
    if (!stale) continue
    if (!worst || days > worst.days) worst = { goal, days }
  }
  return worst
}

/**
 * Metas activas que toca revisar (Sección 6): nunca revisadas, o cuya última
 * revisión es anterior al reviewEveryDays de su plantilla. Determinístico.
 */
export function goalsDueForReview(goals: Goal[], now: Date = new Date()): Goal[] {
  const today = todayISO(now)
  return goals.filter((g) => {
    if (g.status !== 'active') return false
    if (!g.lastReviewedAt) return true
    const every = getTemplate(g.templateKey).reviewEveryDays
    return daysUntil(today, todayISO(new Date(g.lastReviewedAt))) >= every
  })
}

