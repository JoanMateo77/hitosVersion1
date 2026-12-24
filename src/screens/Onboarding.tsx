import { useScrollTopOnChange } from '@/hooks/useScrollTopOnChange'
import { friendlyError } from '@/lib/errors'
import { useState } from 'react'
import { useSession } from '@/app/session'
import { GOTO_WIZARD_KEY } from '@/app/onboardingIntent'
import { completeOnboarding } from '@/services/profile'
import { NICHES, NICHE_QUESTIONS, getNiche, scoreNiche } from '@/domain/niches'
import type { NicheId, PreferredMoment } from '@/lib/types'
import {
  IconChevronLeft,
  IconClock,
  IconMoon,
  IconProgress,
  IconRoute,
  IconSun,
  IconSunrise,
  IconTimer,
} from '@/components/icons'
import { NicheIcon } from '@/components/NicheGlyph'
import { OptionRow } from '@/components/OptionRow'
import { PathIllustration } from '@/components/PathIllustration'

type Step = 'promise' | 'niche' | 'time' | 'moment'
const STEPS: Step[] = ['promise', 'niche', 'time', 'moment']

const TIME_PRESETS = [15, 30, 60]

/**
 * Onboarding: termina con el usuario dentro del wizard, con sus defaults de
 * dedicación y horario ya capturados. Cada respuesta SE USA. Salida discreta
 * para quien prefiere mirar primero — compromete sin secuestrar.
 */
export function Onboarding() {
  const { userId, setProfile } = useSession()

  const [step, setStep] = useState<Step>('promise')
  const [niche, setNiche] = useState<NicheId | null>(null)
  const [minutes, setMinutes] = useState<number>(30)
  const [customTime, setCustomTime] = useState(false)
  const [moment, setMoment] = useState<PreferredMoment | null>(null)

  // Sub-flujo "no sé mi foco": mini-entrevista determinística.
  const [interview, setInterview] = useState(false)
  const [answers, setAnswers] = useState<NicheId[]>([])
  const [suggested, setSuggested] = useState<NicheId | null>(null)

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function answerQuestion(picked: NicheId) {
    const next = [...answers, picked]
    if (next.length >= NICHE_QUESTIONS.length) {
      const result = scoreNiche(next)
      setNiche(result)
      setSuggested(result)
      setInterview(false)
      setAnswers([])
    } else {
      setAnswers(next)
    }
  }

  async function finish(destination: '/meta/nueva' | '/') {
    setSaving(true)
    setError(null)
    try {
      const updated = await completeOnboarding(userId, {
        primaryNiche: niche,
        preferredMoment: moment,
        defaultSessionMinutes: minutes,
      })
      // No navegamos a mano: al marcar el perfil como onboarded, la ruta
      // /onboarding redirige sola. Dejamos escrita la intención (ir al asistente
      // o mirar la app) para que ese redirect sepa a dónde llevar — así se evita
      // la carrera entre navigate() y la propagación del perfil.
      if (destination === '/meta/nueva') sessionStorage.setItem(GOTO_WIZARD_KEY, '1')
      else sessionStorage.removeItem(GOTO_WIZARD_KEY)
      setProfile(updated)
    } catch (err) {
      setError(friendlyError(err, 'No se pudo guardar. Inténtalo de nuevo.'))
      setSaving(false)
    }
  }

  const stepIndex = STEPS.indexOf(step)
  useScrollTopOnChange(stepIndex)

  return (
    <main className="screen screen--full flow-screen">
      <div className="row" style={{ marginTop: 'var(--s2)', alignItems: 'center', gap: 'var(--s3)' }}>
        <div className="stepper spacer" aria-hidden="true">
          {STEPS.map((s, i) => (
            <span
              key={s}
              className={`stepper__dot ${stepDotClass(i, stepIndex)}`}
            />
          ))}
        </div>
        {/* Orientación explícita: los puntos solos no dicen cuánto falta. */}
        <span className="faint tiny">
          Paso {stepIndex + 1} de {STEPS.length}
        </span>
      </div>

      {/* ----- 1 · La promesa ----- */}
      {step === 'promise' && (
        <section className="stack stack--lg" style={{ marginTop: 'var(--s8)', flex: 1 }}>
          <header className="center stack stack--sm onb-hero" style={{ alignItems: 'center' }}>
            <PathIllustration width={200} />
            <h1 className="screen__title">Lógralo</h1>
            <p className="screen__subtitle center">Tu meta, con un compromiso real.</p>
          </header>
          <div className="stack stack--sm">
            {[
              { Icon: IconRoute, label: 'Un camino por etapas', desc: 'Tu meta se divide en pasos editables que se marcan de verdad.' },
              { Icon: IconTimer, label: 'Sesiones comprometidas', desc: 'Eliges días y tiempos; el cronómetro te acompaña en cada una.' },
              { Icon: IconProgress, label: 'Progreso que no se inventa', desc: 'Todo se calcula de lo que realmente haces. Sin humo.' },
            ].map(({ Icon, label, desc }) => (
              <div key={label} className="card card--tight row onb-feature" style={{ alignItems: 'flex-start', gap: 'var(--s3)' }}>
                <span className="option__icon" aria-hidden="true">
                  <Icon size={20} />
                </span>
                <span>
                  <strong>{label}</strong>
                  <span className="small muted" style={{ display: 'block' }}>
                    {desc}
                  </span>
                </span>
              </div>
            ))}
          </div>
          {error && <div className="alert alert--error" role="alert">{error}</div>}
          <button className="btn btn--primary btn--block" onClick={() => setStep('niche')}>
            Empezar
          </button>
          <button
            className="btn--link"
            style={{ alignSelf: 'center', fontSize: 'var(--fs-xs)' }}
            disabled={saving}
            onClick={() => void finish('/')}
          >
            Prefiero mirar la app primero
          </button>
        </section>
      )}

      {/* ----- 2 · Qué cambiar primero ----- */}
      {step === 'niche' && !interview && (
        <section className="stack stack--lg" style={{ marginTop: 'var(--s5)' }}>
          <BackButton onClick={() => setStep('promise')} />
          <header>
            <h1 className="screen__title">¿Qué quieres cambiar primero?</h1>
            <p className="screen__subtitle">El área donde quieres avanzar ahora. Después puedes sumar otras.</p>
          </header>

          {suggested && (
            <div className="alert" style={{ background: 'var(--primary-soft)', color: 'var(--text)' }}>
              Según tus respuestas, tu foco sería <strong>{getNiche(suggested).label}</strong>. Puedes
              cambiarlo abajo.
            </div>
          )}

          <div className="stack stack--sm">
            {NICHES.map((n) => (
              <OptionRow
                key={n.id}
                icon={<NicheIcon area={n.id} size={20} />}
                area={n.id}
                label={n.label}
                desc={n.blurb}
                selected={niche === n.id}
                onClick={() => setNiche(n.id)}
              />
            ))}
          </div>

          <button
            className="btn btn--ghost"
            onClick={() => {
              setInterview(true)
              setAnswers([])
              setSuggested(null)
            }}
          >
            No estoy seguro — ayúdame a descubrirlo
          </button>

          <button className="btn btn--primary btn--block" disabled={!niche} onClick={() => setStep('time')}>
            Continuar
          </button>
        </section>
      )}

      {step === 'niche' && interview && (
        <Interview
          index={answers.length}
          onPick={answerQuestion}
          onCancel={() => {
            setInterview(false)
            setAnswers([])
          }}
        />
      )}

      {/* ----- 3 · Dedicación (sin techo) ----- */}
      {step === 'time' && (
        <section className="stack stack--lg" style={{ marginTop: 'var(--s5)' }}>
          <BackButton onClick={() => setStep('niche')} />
          <header>
            <h1 className="screen__title">¿Cuánto tiempo puedes dedicarle a tu meta?</h1>
            <p className="screen__subtitle">
              Es un punto de partida: después defines cuánto por cada día, y lo ajustas cuando quieras.
            </p>
          </header>
          <div className="stack stack--sm">
            {TIME_PRESETS.map((m) => (
              <OptionRow
                key={m}
                label={`${m} minutos al día`}
                selected={!customTime && minutes === m}
                onClick={() => {
                  setCustomTime(false)
                  setMinutes(m)
                }}
              />
            ))}
            <OptionRow
              label="Otro — tú decides cuánto"
              selected={customTime}
              onClick={() => setCustomTime(true)}
            />
            {customTime && (
              <div className="row" style={{ alignItems: 'center', justifyContent: 'center' }}>
                <button
                  type="button"
                  className="iconbtn"
                  aria-label="Restar 5 minutos"
                  disabled={minutes <= 5}
                  onClick={() => setMinutes((m) => Math.max(5, m - 5))}
                >
                  −
                </button>
                <strong style={{ minWidth: 110, textAlign: 'center', fontSize: 'var(--fs-lg)' }}>
                  {minutesLabel(minutes)}
                </strong>
                <button type="button" className="iconbtn" aria-label="Sumar 5 minutos" onClick={() => setMinutes((m) => m + 5)}>
                  +
                </button>
              </div>
            )}
          </div>
          <button className="btn btn--primary btn--block" onClick={() => setStep('moment')}>
            Continuar
          </button>
        </section>
      )}

      {/* ----- 4 · Tu momento ----- */}
      {step === 'moment' && (
        <section className="stack stack--lg" style={{ marginTop: 'var(--s5)' }}>
          <BackButton onClick={() => setStep('time')} />
          <header>
            <h1 className="screen__title">¿Cuándo te es más fácil cumplir?</h1>
            <p className="screen__subtitle">Sugiere la hora de tus sesiones. Siempre puedes cambiarla.</p>
          </header>
          <div className="stack stack--sm">
            <OptionRow icon={<IconSunrise size={20} />} label="Por la mañana" selected={moment === 'morning'} onClick={() => setMoment('morning')} />
            <OptionRow icon={<IconSun size={20} />} label="Al mediodía" selected={moment === 'midday'} onClick={() => setMoment('midday')} />
            <OptionRow icon={<IconMoon size={20} />} label="Por la noche" selected={moment === 'evening'} onClick={() => setMoment('evening')} />
            <OptionRow icon={<IconClock size={20} />} label="Depende del día" selected={moment === null} onClick={() => setMoment(null)} />
          </div>

          {error && <div className="alert alert--error" role="alert">{error}</div>}

          <button className="btn btn--primary btn--block" disabled={saving} onClick={() => void finish('/meta/nueva')}>
            {saving ? 'Guardando…' : 'Crear mi primera meta'}
          </button>
        </section>
      )}
    </main>
  )
}

/** Atrás del onboarding: vuelve al paso anterior con el patrón único de la app. */
function BackButton({ onClick }: Readonly<{ onClick: () => void }>) {
  return (
    <button type="button" className="back-link" style={{ alignSelf: 'flex-start' }} onClick={onClick}>
      <IconChevronLeft size={18} />
      Atrás
    </button>
  )
}

/** Punto del indicador de pasos: cumplido, actual o pendiente. */
function stepDotClass(i: number, current: number): string {
  if (i < current) return 'stepper__dot--done'
  if (i === current) return 'stepper__dot--active'
  return ''
}

/** "45 min", "1 h" o "1 h 30 min". */
function minutesLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`
  const rest = minutes % 60
  return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${Math.floor(minutes / 60)} h`
}

function Interview({
  index,
  onPick,
  onCancel,
}: Readonly<{
  index: number
  onPick: (niche: NicheId) => void
  onCancel: () => void
}>) {
  const question = NICHE_QUESTIONS[index]
  return (
    <section className="stack stack--lg" style={{ marginTop: 'var(--s5)' }}>
      <BackButton onClick={onCancel} />
      <header>
        <p className="faint small">
          Pregunta {index + 1} de {NICHE_QUESTIONS.length}
        </p>
        <h1 className="screen__title" style={{ marginTop: 4 }}>
          {question.prompt}
        </h1>
      </header>
      <div className="stack stack--sm">
        {question.options.map((opt) => (
          <OptionRow key={opt.label} label={opt.label} onClick={() => onPick(opt.niche)} />
        ))}
      </div>
    </section>
  )
}
