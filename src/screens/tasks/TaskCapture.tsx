import { useMemo, useState, type SubmitEvent } from 'react'
import {
  captureTarget,
  parseTaskInput,
  taskReadback,
  type CaptureScope,
  type ParsedTaskInput,
  type TaskTokenKind,
} from '@/domain/taskInput'
import { Sheet } from '@/components/Sheet'
import { IconArrowUp, IconClose } from '@/components/icons'
import { focusOnMount } from '@/lib/focus'
import { friendlyError } from '@/lib/errors'
import { useSession } from '@/app/session'
import { useEstimateHint } from '@/screens/tasks/useEstimateHint'
import '@/styles/tasks.css'

export type { CaptureScope }

export interface CapturedTask extends ParsedTaskInput {
  /** null = para la semana, sin día. */
  planDate: string | null
  weekStart: string
}

const TOKEN_NAME: Record<TaskTokenKind, string> = { duration: 'tiempo', due: 'plazo' }

/**
 * Hoja para anotar una tarea escribiendo como se habla: "30 min" y "jueves" se
 * reconocen y se muestran como fichas que se pueden quitar. Si el guardado falla,
 * sigue abierta con el texto para reintentar.
 */
export function TaskCapture({
  today,
  day = today,
  initialScope,
  weekAvailable,
  onSave,
  onClose,
}: Readonly<{
  today: string
  /** Día que se ofrece además de la semana. */
  day?: string
  initialScope: CaptureScope
  /** Sin la migración 0023 solo se puede anotar el título para el día. */
  weekAvailable: boolean
  /** Si se rechaza, la hoja muestra el error; si no, quien la abrió la cierra. */
  onSave: (task: CapturedTask) => Promise<void>
  onClose: () => void
}>) {
  const [text, setText] = useState('')
  const [scope, setScope] = useState<CaptureScope>(weekAvailable ? initialScope : 'day')
  const [ignored, setIgnored] = useState<ReadonlySet<TaskTokenKind>>(new Set())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const target = useMemo(() => captureTarget(day, today), [day, today])

  const parsed = useMemo<ParsedTaskInput>(
    () =>
      weekAvailable
        ? parseTaskInput(text, today, ignored, target.weekdayFrom)
        : { title: text.trim(), durationMin: null, dueDate: null, tokens: [] },
    [text, today, ignored, weekAvailable, target],
  )
  const canSave = parsed.title.length > 0
  const { userId } = useSession()
  const estimate = useEstimateHint(userId, weekAvailable)
  const showHint = estimate.hint !== null && parsed.durationMin !== null

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    void save()
  }

  async function save() {
    if (!canSave || saving) return
    if (showHint) estimate.markShown()
    setSaving(true)
    setError(null)
    try {
      await onSave({ ...parsed, planDate: scope === 'day' ? day : null, weekStart: target.weekStart })
    } catch (err) {
      setError(friendlyError(err, 'No se pudo guardar la tarea. Tu texto sigue aquí: inténtalo de nuevo.'))
      setSaving(false)
    }
  }

  return (
    <Sheet onClose={onClose} label="Anotar una tarea" as="form" onSubmit={submit} panelClassName="capture">
      {(close) => (
        <>
          <div className="capture__head">
            <h2 className="capture__title">Anotar una tarea</h2>
            <button type="button" className="iconbtn iconbtn--sm" onClick={close} aria-label="Cerrar">
              <IconClose />
            </button>
          </div>
          <input
            ref={focusOnMount}
            className="capture__input"
            aria-label="Tarea"
            placeholder={weekAvailable ? 'Ej.: Llamar al banco 30 min viernes' : `Agrega algo ${target.phrase.day}…`}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              if (e.target.value.trim() === '') setIgnored(new Set())
            }}
            maxLength={300}
            autoCapitalize="sentences"
            autoCorrect="on"
            enterKeyHint="send"
          />
          {parsed.tokens.length > 0 && (
            <ul className="capture__tokens" aria-label="Reconocido en el texto">
              {parsed.tokens.map((t) => (
                <li key={t.kind}>
                  <button
                    type="button"
                    className="capture__token"
                    aria-label={`Quitar ${TOKEN_NAME[t.kind]} ${t.label}`}
                    onClick={() => setIgnored((prev) => new Set([...prev, t.kind]))}
                  >
                    {t.label}
                    <IconClose size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="capture__foot">
            {weekAvailable && (
              <div className="seg" role="radiogroup" aria-label="Cuándo">
                {(['day', 'week'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={scope === s}
                    className={`seg__btn${scope === s ? ' seg__btn--active' : ''}`}
                    onClick={() => setScope(s)}
                  >
                    {target.label[s]}
                  </button>
                ))}
              </div>
            )}
            <button className="capture__send" type="submit" aria-label="Agregar tarea" disabled={!canSave || saving}>
              <IconArrowUp size={20} />
            </button>
          </div>
          {error && (
            <p className="alert alert--error capture__error" role="alert">
              {error}
            </p>
          )}
          {canSave && (
            <p className="capture__read" aria-live="polite">
              {taskReadback(parsed, target.phrase[scope])}
              {showHint && ` ${estimate.hint}`}
            </p>
          )}
        </>
      )}
    </Sheet>
  )
}
