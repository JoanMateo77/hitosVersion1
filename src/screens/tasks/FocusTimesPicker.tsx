import { useState } from 'react'
import { BREAK_CHOICES, BREAK_RANGE, FOCUS_CHOICES, FOCUS_RANGE, clampMinutes } from '@/domain/taskFocus'
import '@/styles/tasks.css'
import '@/styles/focus.css'

function MinutesChoice({
  label,
  value,
  choices,
  range,
  onChange,
}: Readonly<{
  label: string
  value: number
  choices: readonly number[]
  range: { min: number; max: number }
  onChange: (minutes: number) => void
}>) {
  const custom = !choices.includes(value)
  const [editing, setEditing] = useState(custom)
  const [draft, setDraft] = useState(String(value))

  function commit() {
    const next = clampMinutes(Number(draft), range)
    setDraft(String(next))
    if (next !== value) onChange(next)
  }

  return (
    <fieldset className="field tsheet__group">
      <legend className="field__label">{label}</legend>
      <div className="tsheet__chips">
        {choices.map((m) => (
          <button
            key={m}
            type="button"
            className={`chip tsheet__chip${!editing && value === m ? ' chip--selected' : ''}`}
            aria-pressed={!editing && value === m}
            onClick={() => {
              setEditing(false)
              setDraft(String(m))
              if (m !== value) onChange(m)
            }}
          >
            {m} min
          </button>
        ))}
        <button
          type="button"
          className={`chip tsheet__chip${editing ? ' chip--selected' : ''}`}
          aria-pressed={editing}
          onClick={() => setEditing(true)}
        >
          Otro
        </button>
        {editing && (
          <label className="focus-times__other">
            <input
              className="input"
              type="number"
              inputMode="numeric"
              min={range.min}
              max={range.max}
              value={draft}
              aria-label={`${label}, en minutos (${range.min} a ${range.max})`}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  commit()
                }
              }}
            />
            <span>min</span>
          </label>
        )}
      </div>
    </fieldset>
  )
}

/** Tiempos del ciclo de enfoque: los mismos controles en Perfil y en la pantalla de enfoque. */
export function FocusTimesPicker({
  focusMinutes,
  breakMinutes,
  onChange,
}: Readonly<{
  focusMinutes: number
  breakMinutes: number
  onChange: (times: { focusMinutes: number; breakMinutes: number }) => void
}>) {
  return (
    <div className="stack stack--sm">
      <MinutesChoice
        label="Enfoque"
        value={focusMinutes}
        choices={FOCUS_CHOICES}
        range={FOCUS_RANGE}
        onChange={(m) => onChange({ focusMinutes: m, breakMinutes })}
      />
      <MinutesChoice
        label="Pausa"
        value={breakMinutes}
        choices={BREAK_CHOICES}
        range={BREAK_RANGE}
        onChange={(m) => onChange({ focusMinutes, breakMinutes: m })}
      />
    </div>
  )
}
