import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useSession } from '@/app/session'
import type { Task } from '@/lib/types'
import {
  FocusUnavailableError,
  findOtherTimers,
  finishWithFocus,
  getFocusTask,
  pauseOtherTimers,
  startFocus,
  stopFocus,
  type OtherTimers,
} from '@/services/taskFocus'
import { setFocusTimes } from '@/services/profile'
import { cycleRemaining, formatCountdown, isStale, openSeconds, spentLabel } from '@/domain/taskFocus'
import { looseArea } from '@/domain/looseArea'
import { formatDuration } from '@/domain/timeFormat'
import { nicheAccent } from '@/lib/nicheAccent'
import { friendlyError } from '@/lib/errors'
import { LoadingScreen } from '@/components/LoadingScreen'
import { useWakeLock } from '@/hooks/useWakeLock'
import { SessionRing } from '@/components/SessionRing'
import { Disclosure } from '@/components/Disclosure'
import { IconCheck, IconChevronLeft, IconPause, IconPlay, IconSkipForward } from '@/components/icons'
import { FocusTimesPicker } from '@/screens/tasks/FocusTimesPicker'
import '@/styles/session-plan.css'
import '@/styles/focus.css'

type Load =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'missing' }
  | { state: 'unavailable'; title: string | null }
  | { state: 'ready' }

function minutesLabel(seconds: number): string {
  const m = Math.floor(seconds / 60)
  return m < 1 ? 'menos de 1 min' : formatDuration(m)
}

/** "Llevas 40 min de 1 h", o solo lo acumulado si la tarea no tiene estimado. */
function totalLine(spent: number, durationMin: number | null): string {
  return spentLabel(spent, durationMin) ?? (spent > 0 ? `Llevas ${minutesLabel(spent)} en esta tarea` : 'Aún sin tiempo en esta tarea')
}

/**
 * Enfoque opcional de una tarea: ciclos de enfoque y pausa con los tiempos del
 * perfil. El intervalo abierto vive en la base (sobrevive a recargas); la pausa
 * entre ciclos es solo de pantalla.
 */
export function TaskFocus() {
  const { taskId = '' } = useParams()
  const { userId, profile, setProfile } = useSession()
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [task, setTask] = useState<Task | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cycles, setCycles] = useState(0)
  // Segundos del ciclo actual corridos antes de una pausa: al reanudar se sigue el mismo ciclo.
  const [doneInCycle, setDoneInCycle] = useState(0)
  const [breakEndsAt, setBreakEndsAt] = useState<number | null>(null)
  const [conflict, setConflict] = useState<OtherTimers | null>(null)
  const [finished, setFinished] = useState(false)
  const focusMin = profile.focusMinutes
  const breakMin = profile.breakMinutes
  const endingRef = useRef(false)

  useEffect(() => {
    let active = true
    getFocusTask(taskId)
      .then(async ({ task: found, available }) => {
        if (!active) return
        if (!found) return setLoad({ state: 'missing' })
        if (!available) return setLoad({ state: 'unavailable', title: found.title })
        let current = found
        if (isStale(found, new Date())) {
          current = await stopFocus(found, new Date(), focusMin)
          if (active) setNotice('El cronómetro quedó abierto más de 4 horas: contamos un solo ciclo.')
        }
        if (!active) return
        setTask(current)
        setFinished(current.status === 'done')
        setLoad({ state: 'ready' })
      })
      .catch((err) => active && setLoad({ state: 'error', message: friendlyError(err, 'No se pudo abrir la tarea.') }))
    return () => {
      active = false
    }
    // Los tiempos del perfil solo importan al cerrar un cronómetro olvidado al abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId])

  const running = Boolean(task?.focusStartedAt)
  const onBreak = !running && breakEndsAt !== null
  useWakeLock(running)

  useEffect(() => {
    if (!running && !onBreak) return
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [running, onBreak])

  const remaining = task ? cycleRemaining(task, now, focusMin, doneInCycle) : focusMin * 60
  const breakLeft = breakEndsAt === null ? 0 : Math.max(0, Math.round((breakEndsAt - now.getTime()) / 1000))

  const guard = useCallback(
    async (fn: () => Promise<void>) => {
      setSaving(true)
      setError(null)
      try {
        await fn()
      } catch (err) {
        setError(err instanceof FocusUnavailableError ? err.message : friendlyError(err, 'No se pudo guardar el tiempo.'))
      } finally {
        setSaving(false)
      }
    },
    [],
  )

  const endCycle = useCallback(() => {
    if (!task || endingRef.current) return
    endingRef.current = true
    void guard(async () => {
      setTask(await stopFocus(task, new Date(), focusMin))
      setCycles((c) => c + 1)
      setDoneInCycle(0)
      setBreakEndsAt(Date.now() + breakMin * 60_000)
    }).finally(() => {
      endingRef.current = false
    })
  }, [task, focusMin, breakMin, guard])

  useEffect(() => {
    if (running && remaining === 0) endCycle()
  }, [running, remaining, endCycle])

  useEffect(() => {
    if (onBreak && breakLeft === 0) {
      setBreakEndsAt(null)
      setNotice('Terminó la pausa. Empieza otro ciclo cuando quieras.')
    }
  }, [onBreak, breakLeft])

  async function begin(current: Task) {
    setBreakEndsAt(null)
    setNotice(null)
    setTask(await startFocus(current, new Date()))
  }

  function start() {
    if (!task) return
    void guard(async () => {
      const others = await findOtherTimers(userId, { taskId: task.id })
      if (others.tasks.length > 0 || others.sessionIds.length > 0) {
        setConflict(others)
        return
      }
      await begin(task)
    })
  }

  function pauseOthersAndStart() {
    if (!task || !conflict) return
    const others = conflict
    setConflict(null)
    void guard(async () => {
      await pauseOtherTimers(others, new Date(), focusMin)
      await begin(task)
    })
  }

  function pause() {
    if (!task) return
    void guard(async () => {
      const ran = openSeconds(task, new Date())
      setTask(await stopFocus(task, new Date(), focusMin))
      setDoneInCycle((d) => d + ran)
    })
  }

  function markDone() {
    if (!task) return
    void guard(async () => {
      setTask(await finishWithFocus(task, new Date(), focusMin))
      setBreakEndsAt(null)
      setFinished(true)
    })
  }

  function saveTimes(times: { focusMinutes: number; breakMinutes: number }) {
    void guard(async () => setProfile(await setFocusTimes(userId, times)))
  }

  if (load.state === 'loading') return <LoadingScreen />
  if (load.state === 'error') return <LoadingScreen error={load.message} />

  const back = (
    <Link className="back-link" to="/" aria-label="Volver a tu día">
      <IconChevronLeft size={18} />
      Tu día
    </Link>
  )

  if (load.state !== 'ready' || !task) {
    return (
      <main className="screen screen--full flow-screen flow-screen--session">
        <div className="row focus-top">{back}</div>
        <div className="stack center session-body focus-empty">
          <h1 className="focus-empty__title">
            {load.state === 'missing' ? 'No encontramos esta tarea' : 'El enfoque aún no está disponible'}
          </h1>
          <p className="muted">
            {load.state === 'missing'
              ? 'Puede que se haya eliminado. Vuelve a tu día para ver tus tareas.'
              : 'Falta una actualización de la base de datos para guardar el tiempo de tus tareas. Mientras tanto puedes tacharlas como siempre.'}
          </p>
        </div>
      </main>
    )
  }

  const spentNow = task.spentSeconds + openSeconds(task, now)
  const area = looseArea(task.title, task.area)
  const cycleLabel = cycles === 1 ? '1 ciclo completado' : `${cycles} ciclos completados`

  return (
    <main className="screen screen--full flow-screen flow-screen--session" style={nicheAccent(area)}>
      <div className="row focus-top">{back}</div>

      <div className="stack stack--lg center session-body focus-body">
        <div className="session-head">
          <h1 className="session-head__goal focus-head__title">
            <span className="session-head__title">{task.title}</span>
          </h1>
          <span className="session-head__meta" aria-live="polite">
            {totalLine(spentNow, task.durationMin)}
          </span>
        </div>

        {finished ? (
          <div className="stack stack--sm focus-done">
            <span className="session-done__badge" aria-hidden="true">
              <IconCheck size={30} />
            </span>
            <h2 className="focus-done__title">Tarea hecha</h2>
            <p className="muted">
              {spentNow > 0 ? `${minutesLabel(spentNow)} de enfoque en total.` : 'Tachada sin cronómetro.'}
              {cycles > 0 ? ` ${cycleLabel} en esta sentada.` : ''}
            </p>
            <Link to="/" className="btn btn--primary btn--block">
              Volver a tu día
            </Link>
          </div>
        ) : (
          <>
            <SessionRing progress={onBreak ? 1 - breakLeft / (breakMin * 60) : 1 - remaining / (focusMin * 60)}>
              <strong className="ring__time">{formatCountdown(onBreak ? breakLeft : remaining)}</strong>
              <span className="small muted">
                {onBreak ? `pausa de ${breakMin} min` : `ciclo de ${focusMin} min${!running && doneInCycle > 0 ? ', en pausa' : ''}`}
              </span>
            </SessionRing>

            <p className="small muted focus-cycles">{cycles > 0 ? cycleLabel : 'Enfoque opcional: úsalo solo si te ayuda.'}</p>

            {notice && <output className="small muted center focus-notice">{notice}</output>}
            {error && (
              <div className="alert alert--error" role="alert">
                {error}
              </div>
            )}

            {conflict && (
              <div className="card stack stack--sm focus-conflict" role="alertdialog" aria-label="Otro cronómetro en marcha">
                <p style={{ margin: 0 }}>
                  {conflict.tasks.length > 0
                    ? `"${conflict.tasks[0].title}" tiene el cronómetro en marcha.`
                    : 'Tienes una sesión de meta con el reloj en marcha.'}{' '}
                  Solo corre un cronómetro a la vez.
                </p>
                <div className="row">
                  <button type="button" className="btn btn--secondary" style={{ flex: 1 }} onClick={() => setConflict(null)}>
                    Cancelar
                  </button>
                  <button type="button" className="btn btn--primary" style={{ flex: 1 }} disabled={saving} onClick={pauseOthersAndStart}>
                    Pausarlo y empezar
                  </button>
                </div>
              </div>
            )}

            {!conflict && (
              <div className="row focus-actions">
                {running && (
                  <>
                    <button type="button" className="btn btn--ghost" disabled={saving} onClick={pause}>
                      <IconPause size={15} /> Pausar
                    </button>
                    <button type="button" className="btn btn--ghost" disabled={saving} onClick={endCycle}>
                      <IconSkipForward size={15} /> Terminar ciclo
                    </button>
                  </>
                )}
                {onBreak && (
                  <button type="button" className="btn btn--ghost" disabled={saving} onClick={() => setBreakEndsAt(null)}>
                    <IconSkipForward size={15} /> Saltar pausa
                  </button>
                )}
                {!running && !onBreak && (
                  <button type="button" className="btn btn--primary" disabled={saving} onClick={start}>
                    <IconPlay size={14} /> {doneInCycle > 0 ? 'Reanudar' : cycles > 0 ? 'Otro ciclo' : 'Empezar ciclo'}
                  </button>
                )}
              </div>
            )}

            <button type="button" className="btn btn--secondary btn--block" disabled={saving} onClick={markDone}>
              <IconCheck size={16} /> Marcar como hecha
            </button>

            <div className="card card--tight focus-times">
              <Disclosure summary={<span className="section-title">Ajustar tiempos</span>}>
                <FocusTimesPicker focusMinutes={focusMin} breakMinutes={breakMin} onChange={saveTimes} />
              </Disclosure>
            </div>
          </>
        )}
      </div>
    </main>
  )
}
