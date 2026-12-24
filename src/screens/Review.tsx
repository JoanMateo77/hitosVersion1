import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useSession } from '@/app/session'
import type { Goal, Milestone, Session } from '@/lib/types'
import { listGoals, markGoalReviewed, setGoalStatus } from '@/services/goals'
import { listMilestones, setMilestoneDone } from '@/services/milestones'
import { listSessionsInRange } from '@/services/sessions'
import { goalsDueForReview } from '@/domain/dailyPlan'
import { addDays, startOfWeek, todayISO } from '@/lib/date'
import { LoadingScreen } from '@/components/LoadingScreen'
import { Celebration } from '@/components/Celebration'
import { useToast } from '@/app/toast'
import { Disclosure } from '@/components/Disclosure'
import { IconCheck, IconChevronLeft, IconSprout } from '@/components/icons'
import { PathIllustration } from '@/components/PathIllustration'
import { NicheGlyph } from '@/components/NicheGlyph'
import { goalAccent, goalTone } from '@/lib/goalAccent'
import { getNiche } from '@/domain/niches'
import { countLabel } from '@/lib/plural'

/**
 * Revisión semanal guiada (Sección 6): recorre tus metas activas una por una y
 * te deja confirmar que sigues, avanzar de etapa o pausarla. Cada confirmación
 * marca la meta como revisada (last_reviewed_at), así no vuelve a pedirla hasta
 * que pase su frecuencia de revisión.
 *
 * Vive dentro del AppShell (con el menú lateral), igual que Hoy y Metas: es una
 * tarea más de la app, no un flujo aparte que flota en el vacío.
 */
type TallyKey = 'kept' | 'advanced' | 'achieved' | 'paused'

/** Tramo de la barra de etapas: cumplido, el actual o pendiente. */
function segClass(i: number, stage: number): string {
  if (i < stage) return 'done'
  if (i === stage) return 'current'
  return ''
}

/** Sin metas que toquen revisión. */
function ReviewEmpty({ onHome }: Readonly<{ onHome: () => void }>) {
  return (
    <main className="screen review-focus">
      <header className="screen__header">
        <h1 className="screen__title">Revisión guiada</h1>
      </header>
      <div className="empty">
        <PathIllustration width={180} done={2} className="review-illus" />
        <p className="empty__title">Nada para revisar por ahora</p>
        <p className="muted" style={{ marginBottom: 'var(--s4)' }}>
          Cuando una de tus metas toque revisión, la repasamos aquí.
        </p>
        <button className="btn btn--primary" onClick={onHome}>
          Volver a hoy
        </button>
      </div>
    </main>
  )
}

function tallyChips(tally: Record<TallyKey, number>, skipped: number): string[] {
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  return [
    tally.advanced > 0 && count(tally.advanced, 'avanzada', 'avanzadas'),
    tally.achieved > 0 && count(tally.achieved, 'lograda', 'logradas'),
    tally.kept > 0 && `${tally.kept} en marcha`,
    tally.paused > 0 && `${tally.paused} en pausa`,
    skipped > 0 && `${skipped} para después`,
  ].filter((c): c is string => typeof c === 'string')
}

/** Cierre de la revisión: qué se hizo y adónde ir. */
function ReviewSummary({
  total,
  skipped,
  tally,
  won,
  onCelebrated,
  onGo,
}: Readonly<{
  total: number
  skipped: number
  tally: Record<TallyKey, number>
  won: string | null
  onCelebrated: () => void
  onGo: (path: string) => void
}>) {
  const chips = tallyChips(tally, skipped)

  // Solo celebramos si de verdad revisaste algo: si saltaste todo, un cierre
  // neutro (nada que festejar) en vez de confeti inmerecido.
  const reviewedCount = total - skipped
  const reviewedAny = reviewedCount > 0

  return (
    <main className="screen review-focus">
      {/* Primero en el árbol a propósito: lograr la última meta pasa a este
          resumen en el mismo tick, y así la celebración no se remonta. */}
      {won && <Celebration title={won} onDone={onCelebrated} />}
      <div className="empty">
        {reviewedAny ? (
          <PathIllustration width={200} done={3} className="review-illus" />
        ) : (
          <IconSprout size={56} style={{ color: 'var(--text-muted)' }} />
        )}
        <h1 className="screen__title" style={{ marginTop: 'var(--s4)' }}>
          {reviewedAny ? 'Revisión lista' : 'Lo dejaste para después'}
        </h1>
        <p className="muted">
          {reviewedAny
            ? `Repasaste ${reviewedCount} de ${countLabel(total, 'meta', 'metas')}. Así se mantiene el rumbo.`
            : 'No revisaste ninguna meta esta vez. Cuando quieras, la retomas desde aquí.'}
        </p>
        {chips.length > 0 && (
          <div
            className="row wrap"
            style={{ justifyContent: 'center', gap: 'var(--s2)', marginTop: 'var(--s3)' }}
          >
            {chips.map((c) => (
              <span key={c} className="tag">
                {c}
              </span>
            ))}
          </div>
        )}
        <div
          className="stack stack--sm"
          style={{ marginTop: 'var(--s6)', width: 'min(340px, 100%)' }}
        >
          <button className="btn btn--primary btn--block" onClick={() => onGo('/progreso')}>
            Ver cómo vas
          </button>
          <button className="btn--link" onClick={() => onGo('/')}>
            Volver a hoy
          </button>
        </div>
      </div>
    </main>
  )
}

export function Review() {
  const { userId } = useSession()
  const navigate = useNavigate()
  const { toast } = useToast()

  const [goals, setGoals] = useState<Goal[]>([])
  const [milestonesByGoal, setMilestonesByGoal] = useState<Map<string, Milestone[]>>(new Map())
  // Sesiones de los últimos 30 días: contexto para decidir con datos, no de memoria.
  const [sessions, setSessions] = useState<Session[]>([])
  const [index, setIndex] = useState(0)
  const [skipped, setSkipped] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  // Momento focal: una meta quedó lograda dentro de la revisión.
  const [won, setWon] = useState<string | null>(null)
  // Tally de lo que hiciste en esta sesión, para el resumen final.
  const [tally, setTally] = useState<Record<TallyKey, number>>({
    kept: 0,
    advanced: 0,
    achieved: 0,
    paused: 0,
  })

  useEffect(() => {
    let active = true
    const today = todayISO()
    Promise.all([listGoals(userId), listSessionsInRange(userId, addDays(today, -29), today)])
      .then(async ([gs, sess]) => {
        const due = goalsDueForReview(gs)
        // Hitos reales de cada meta a revisar (pocas): el avance se marca ahí.
        const lists = await Promise.all(due.map((g) => listMilestones(g.id)))
        if (!active) return
        setGoals(due)
        setSessions(sess)
        setMilestonesByGoal(new Map(due.map((g, i) => [g.id, lists[i]])))
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (!active) return
        console.error('Fallo al cargar la revisión:', err)
        setError('No se pudieron cargar tus metas. Inténtalo de nuevo en un momento.')
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [userId])

  function act(fn: () => Promise<unknown>, key: TallyKey) {
    setWorking(true)
    setError(null)
    fn()
      .then(() => {
        setTally((t) => ({ ...t, [key]: t[key] + 1 }))
        setIndex((i) => i + 1)
      })
      .catch((err: unknown) => {
        // Nunca mostramos el mensaje crudo del servidor (llegaba a pintarse el
        // error de Postgres en inglés). Copy propio, siempre en español.
        console.error('Fallo al guardar la revisión:', err)
        setError('No se pudo guardar tu revisión. Inténtalo de nuevo en un momento.')
      })
      .finally(() => setWorking(false))
  }

  if (loading) return <LoadingScreen />

  const total = goals.length
  const goal = goals[index]

  // Sin esto, un fallo de carga se leería como "nada para revisar".
  if (error && total === 0) return <LoadingScreen error={error} />
  if (total === 0) return <ReviewEmpty onHome={() => navigate('/')} />

  if (!goal) {
    return (
      <ReviewSummary
        total={total}
        skipped={skipped}
        tally={tally}
        won={won}
        onCelebrated={() => setWon(null)}
        onGo={(path) => navigate(path)}
      />
    )
  }

  const goalMilestones = [...(milestonesByGoal.get(goal.id) ?? [])].sort(
    (a, b) => a.position - b.position,
  )
  const milestones = goalMilestones.map((m) => m.title)
  const stage = goalMilestones.filter((m) => m.doneAt !== null).length
  const firstPending = goalMilestones.find((m) => m.doneAt === null) ?? null
  const canAdvance = firstPending !== null

  // Contexto para decidir: cuánto trabajaste esta meta últimamente.
  const goalDone = sessions.filter(
    (s) => s.goalId === goal.id && (s.status === 'done' || s.status === 'partial'),
  )
  const weekCount = goalDone.filter((s) => s.date >= startOfWeek(todayISO())).length

  /**
   * Qué hace el botón de avance según el camino: cumplir la etapa actual,
   * cumplir la última (y lograr la meta) o, con el camino ya completo, cerrarla.
   */
  function advanceAction(): { label: string; tally: TallyKey; run: () => Promise<void> } {
    if (!canAdvance || !firstPending) {
      return {
        label: 'Marcar como lograda',
        tally: 'achieved',
        run: async () => {
          // Camino ya completo pero la meta seguía activa: cerramos el ciclo.
          await setGoalStatus(goal.id, 'done')
          setWon('¡Meta lograda!')
          toast('¡Meta lograda!', 'success')
        },
      }
    }
    const pending = firstPending
    if (stage + 1 >= milestones.length) {
      return {
        label: 'Logré la meta',
        tally: 'achieved',
        run: async () => {
          // Completar la última etapa cierra el ciclo: camino completo + meta lograda.
          await markPendingDone(pending)
          await setGoalStatus(goal.id, 'done')
          setWon('¡Meta lograda!')
          toast('¡Meta lograda! Recorriste todo el camino.', 'success')
        },
      }
    }
    return {
      label: `Cumplí la etapa “${pending.title}”`,
      tally: 'advanced',
      run: async () => {
        await markPendingDone(pending)
        await markGoalReviewed(goal.id)
        toast(`Etapa cumplida: ${pending.title}`, 'success')
      },
    }
  }

  function markPendingDone(m: Milestone) {
    return setMilestoneDone(m.id, true).then((updated) => {
      setMilestonesByGoal((prev) => {
        const next = new Map(prev)
        next.set(
          goal.id,
          (next.get(goal.id) ?? []).map((x) => (x.id === updated.id ? updated : x)),
        )
        return next
      })
    })
  }

  const advance = advanceAction()

  return (
    <main className="screen review-focus">
      {won && <Celebration title={won} onDone={() => setWon(null)} />}
      <Link to="/" className="back-link" style={{ alignSelf: 'flex-start' }}>
        <IconChevronLeft size={18} />
        Tu día
      </Link>
      <p className="muted small review-count">
        Revisión guiada · Meta {index + 1} de {total}
      </p>
      {/* La meta que se revisa, pintada con el color de su área. No se toca: sin relieve. */}
      <section className="fc-card review-goal" style={goalAccent(goal)} aria-labelledby="review-goal-title">
        <div className="row" style={{ alignItems: 'center', gap: 'var(--s3)' }}>
          <NicheGlyph area={goal.area} tone={goalTone(goal)} size="md" />
          <span className="review-goal__kicker">{getNiche(goal.area).label}</span>
        </div>
        <h1 id="review-goal-title" className="fc-card__title review-goal__title">
          {goal.title}
        </h1>
        {milestones.length > 0 && (
          <div className="segbar" aria-hidden="true">
            {milestones.map((m, i) => (
              <span key={`${i}-${m}`} className={segClass(i, stage)} />
            ))}
          </div>
        )}
        <div className="stack" style={{ gap: 4 }}>
          <span className="review-goal__kicker">
            {stage >= milestones.length ? 'Camino completo' : `Etapa ${stage + 1} de ${milestones.length}`}
          </span>
          {milestones.length > 0 && stage < milestones.length && (
            <p className="review-goal__stage">
              <strong>{milestones[stage]}</strong>
              {milestones[stage + 1] && <span> → {milestones[stage + 1]}</span>}
            </p>
          )}
        </div>
        <span className="fc-card__meta">
          {weekCount > 0
            ? `${countLabel(weekCount, 'sesión cumplida', 'sesiones cumplidas')} esta semana`
            : 'Sin sesiones esta semana'}
        </span>
      </section>
      {goal.why && (
        <Disclosure summary="Tu porqué">
          <p className="small muted" style={{ margin: 0 }}>{goal.why}</p>
        </Disclosure>
      )}

      {error && (
        <div className="alert alert--error" role="alert" style={{ marginTop: 'var(--s4)' }}>
          {error}
        </div>
      )}

      <div className="stack stack--sm" style={{ marginTop: 'var(--s5)' }}>
        <button
          className="btn btn--primary btn--block"
          disabled={working}
          onClick={() =>
            act(async () => {
              await markGoalReviewed(goal.id)
              toast('Revisada. Seguimos.', 'success')
            }, 'kept')
          }
        >
          <IconCheck size={18} /> Sigo con esto
        </button>
        {/* Avanzar y pausar son secundarios (mismo estilo, sin relieve): el
            azul con relieve queda solo para "Sigo con esto". */}
        <button
          className="btn btn--secondary btn--block"
          disabled={working}
          onClick={() => act(advance.run, advance.tally)}
        >
          {advance.label}
        </button>
        <button
          className="btn btn--secondary btn--block"
          disabled={working}
          onClick={() =>
            act(async () => {
              await setGoalStatus(goal.id, 'paused')
              toast('Pausada. La retomas cuando quieras.')
            }, 'paused')
          }
        >
          Pausar esta meta
        </button>
        <button
          className="btn--link"
          style={{ alignSelf: 'center' }}
          disabled={working}
          onClick={() => {
            // Saltar no marca revisada: la meta vuelve a pedir revisión la próxima vez.
            setSkipped((n) => n + 1)
            setIndex((i) => i + 1)
          }}
        >
          Saltar por ahora
        </button>
      </div>
    </main>
  )
}
