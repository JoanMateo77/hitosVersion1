import type { CSSProperties } from 'react'
import type { Task } from '@/lib/types'
import { looseArea } from '@/domain/looseArea'
import { formatDuration } from '@/domain/timeFormat'
import '@/styles/tasks.css'

/** "De esta semana": tareas sin día para ponerlas aquí con un toque. Sin tareas no se muestra. */
export function WeekSuggestions({ tasks, onPick }: Readonly<{ tasks: Task[]; onPick: (t: Task) => void }>) {
  if (tasks.length === 0) return null
  return (
    <section className="wk-sugg" aria-label="De esta semana">
      <span className="field__label">De esta semana</span>
      <ul className="wk-tray__list">
        {tasks.map((t) => (
          <li key={t.id} style={{ '--c': `var(--niche-${looseArea(t.title, t.area)})` } as CSSProperties}>
            <button type="button" className="wk-sugg__btn" onClick={() => onPick(t)}>
              <span className="wk-row__dot" aria-hidden="true" />
              <span className="wk-row__text">
                <span className="wk-row__title">{t.title}</span>
              </span>
              <span className="wk-len wk-len--plain">{t.durationMin ? formatDuration(t.durationMin) : 'sin tiempo'}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
