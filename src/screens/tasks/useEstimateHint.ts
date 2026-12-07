import { useEffect, useState } from 'react'
import { captureHint, estimateTrend, STATS_WEEKS } from '@/domain/estimateStats'
import { addDays, todayISO } from '@/lib/date'
import { sessionCache } from '@/lib/sessionCache'
import { listTasksForStats } from '@/services/taskFocus'

/** Una vez por pestaña: repetirlo en cada captura sería un regaño. */
const SHOWN_KEY = 'estimate-hint-shown'

/**
 * Aviso de tendencia al capturar ("sueles tardar un poco más"). Nunca cambia el
 * valor elegido; si la carga falla, simplemente no hay aviso.
 */
export function useEstimateHint(userId: string, enabled: boolean): { hint: string | null; markShown: () => void } {
  const cacheKey = `estimate-hint:${userId}`
  const [hint, setHint] = useState<string | null>(() => sessionCache.get<string | null>(cacheKey) ?? null)

  useEffect(() => {
    if (!enabled || sessionCache.has(cacheKey) || sessionCache.has(SHOWN_KEY)) return
    let active = true
    listTasksForStats(userId, `${addDays(todayISO(), -7 * STATS_WEEKS)}T00:00:00`)
      .then((tasks) => {
        const next = captureHint(estimateTrend(tasks))
        sessionCache.set(cacheKey, next)
        if (active) setHint(next)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [userId, enabled, cacheKey])

  return {
    hint: sessionCache.has(SHOWN_KEY) ? null : hint,
    markShown: () => sessionCache.set(SHOWN_KEY, true),
  }
}
