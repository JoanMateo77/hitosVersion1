import type { CSSProperties } from 'react'
import type { EstimateStats } from '@/domain/estimateStats'
import { MIN_FOR_TREND } from '@/domain/estimateStats'
import { getNiche } from '@/domain/niches'
import { formatDuration } from '@/domain/timeFormat'
import { formatLongDate, parseISO } from '@/lib/date'
import '@/styles/focus.css'

const WEEK_LABEL = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' })

function minutes(m: number): string {
  return m === 0 ? '0 min' : formatDuration(m)
}

function EstimateChart({ weeks }: Readonly<{ weeks: EstimateStats['weeks'] }>) {
  const max = Math.max(1, ...weeks.flatMap((w) => [w.estimatedMin, w.actualMin]))
  return (
    <figure className="tt-chart">
      <figcaption className="tt-legend">
        <span className="tt-legend__item">
          <i className="tt-swatch tt-swatch--est" aria-hidden="true" /> Estimado
        </span>
        <span className="tt-legend__item">
          <i className="tt-swatch tt-swatch--real" aria-hidden="true" /> Real
        </span>
      </figcaption>
      <ol className="tt-weeks">
        {weeks.map((w, i) => {
          const current = i === weeks.length - 1
          const label =
            w.count === 0
              ? `Semana del ${formatLongDate(w.weekStart)}: sin tareas con tiempo`
              : `Semana del ${formatLongDate(w.weekStart)}: estimado ${minutes(w.estimatedMin)}, real ${minutes(w.actualMin)}`
          return (
            <li key={w.weekStart} className={`tt-weeks__col${current ? ' tt-weeks__col--now' : ''}`} title={label}>
              <span className="tt-weeks__plot" role="img" aria-label={label}>
                <span className="tt-bar tt-bar--est" style={{ height: `${(w.estimatedMin / max) * 100}%` }} />
                <span className="tt-bar tt-bar--real" style={{ height: `${(w.actualMin / max) * 100}%` }} />
              </span>
              <span className="tt-weeks__lbl" aria-hidden="true">
                {current ? 'Esta' : WEEK_LABEL.format(parseISO(w.weekStart)).replace('.', '')}
              </span>
            </li>
          )
        })}
      </ol>
    </figure>
  )
}

/** "Tiempo en tareas" de Progreso: estimado frente a real, por área y la semana en curso. */
export function TaskTimeStats({ stats }: Readonly<{ stats: EstimateStats }>) {
  const { weeks, trend, missingForTrend, byArea, thisWeek } = stats
  const hasWeeks = weeks.some((w) => w.count > 0)
  const maxArea = Math.max(1, ...byArea.map((a) => a.actualMin))

  return (
    <section className="card stack stack--sm tt" aria-labelledby="tt-title">
      <h2 className="section-title" id="tt-title">
        Tiempo en tareas
      </h2>

      {thisWeek.total > 0 && (
        <div className="tt-tiles">
          <p className="tt-tile">
            <strong>
              {thisWeek.done} de {thisWeek.total}
            </strong>
            <span>tareas hechas esta semana</span>
          </p>
          {thisWeek.dueTotal > 0 && (
            <p className="tt-tile">
              <strong>
                {thisWeek.dueKept} de {thisWeek.dueTotal}
              </strong>
              <span>dentro del plazo</span>
            </p>
          )}
        </div>
      )}

      {trend ? (
        <p className="tt-trend">{trend.sentence}</p>
      ) : (
        <p className="small muted tt-trend">
          Cuando completes {MIN_FOR_TREND} tareas con tiempo estimado usando Enfocarme, aquí verás qué tan bien
          estimas. {missingForTrend === 1 ? 'Te falta 1.' : `Te faltan ${missingForTrend}.`}
        </p>
      )}

      {hasWeeks && <EstimateChart weeks={weeks} />}

      {byArea.length > 0 && (
        <div className="stack stack--sm">
          <h3 className="tt-sub">Tiempo real por área</h3>
          <ul className="tt-areas">
            {byArea.map((a) => (
              <li key={a.area} className="tt-area" style={{ '--c': `var(--niche-${a.area})` } as CSSProperties}>
                <span className="tt-area__name">{getNiche(a.area).label}</span>
                <span className="tt-area__track" aria-hidden="true">
                  <span className="tt-area__bar" style={{ width: `${(a.actualMin / maxArea) * 100}%` }} />
                </span>
                <span className="tt-area__val">{minutes(a.actualMin)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
