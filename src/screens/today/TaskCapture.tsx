import { useMemo, useState, type SubmitEvent } from 'react'
import { parseTaskInput, taskReadback, type CaptureScope, type ParsedTaskInput, type TaskTokenKind } from '@/domain/taskInput'
import { Sheet } from '@/components/Sheet'
import { IconArrowUp, IconClose } from '@/components/icons'
import { focusOnMount } from '@/lib/focus'
import { useSession } from '@/app/session'
import { useEstimateHint } from '@/screens/tasks/useEstimateHint'
import '@/styles/tasks.css'

export type { CaptureScope }

export interface CapturedTask extends ParsedTaskInput {
  scope: CaptureScope
}

const TOKEN_NAME: Record<TaskTokenKind, string> = { duration: 'tiempo', due: 'plazo' }

/**
 * Hoja para anotar una tarea escribiendo como se habla: "30 min" y "jueves" se
 * reconocen y se muestran como fichas que se pueden quitar.
 */
export function TaskCapture({
  today,
  initialScope,
  weekAvailable,
  onSave,
  onClose,
}: Readonly<{
  today: string
  initialScope: CaptureScope
  /** Sin la migración 0023 solo se puede anotar el título para hoy. */
  weekAvailable: boolean
  onSave: (task: CapturedTask) => void
  onClose: () => void
}>) {
  const [text, setText] = useState('')
  const [scope, setScope] = useState<CaptureScope>(weekAvailable ? initialScope : 'today')
  const [ignored, setIgnored] = useState<ReadonlySet<TaskTokenKind>>(new Set())

  const parsed = useMemo<ParsedTaskInput>(
    () =>
      weekAvailable
        ? parseTaskInput(text, today, ignored)
        : { title: text.trim(), durationMin: null, dueDate: null, tokens: [] },
    [text, today, ignored, weekAvailable],
  )
  const canSave = parsed.title.length > 0
  const { userId } = useSession()
  const estimate = useEstimateHint(userId, weekAvailable)
  const showHint = estimate.hint !== null && parsed.durationMin !== null

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!canSave) return
    if (showHint) estimate.markShown()
    onSave({ ...parsed, scope })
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
            placeholder={weekAvailable ? 'Ej.: Llamar al banco 30 min viernes' : 'Agrega algo para hoy…'}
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
                {(['today', 'week'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={scope === s}
                    className={`seg__btn${scope === s ? ' seg__btn--active' : ''}`}
                    onClick={() => setScope(s)}
                  >
                    {s === 'today' ? 'Hoy' : 'Esta semana'}
                  </button>
                ))}
              </div>
            )}
            <button className="capture__send" type="submit" aria-label="Agregar tarea" disabled={!canSave}>
              <IconArrowUp size={20} />
            </button>
          </div>
          {canSave && (
            <p className="capture__read" aria-live="polite">
              {taskReadback(parsed, scope)}
              {showHint && ` ${estimate.hint}`}
            </p>
          )}
        </>
      )}
    </Sheet>
  )
}
