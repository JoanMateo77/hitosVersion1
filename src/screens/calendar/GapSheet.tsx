import type { Task } from '@/lib/types'
import { minutesToTime } from '@/domain/clock'
import { formatTime12, formatWeekday } from '@/lib/date'
import { Sheet } from '@/components/Sheet'
import { IconClose, IconPlus } from '@/components/icons'
import { WeekSuggestions } from '@/screens/calendar/WeekSuggestions'

/** Al tocar un hueco libre: primero lo de la semana que cabe ahí; "Algo nuevo" abre el formulario de siempre. */
export function GapSheet({
  day,
  startMin,
  endMin,
  suggestions,
  onPick,
  onNew,
  onClose,
}: Readonly<{
  day: string
  startMin: number
  endMin: number
  suggestions: Task[]
  onPick: (t: Task) => void
  onNew: () => void
  onClose: () => void
}>) {
  const range = `${formatTime12(minutesToTime(startMin))} a ${formatTime12(minutesToTime(endMin))}`
  return (
    <Sheet onClose={onClose} label="¿Qué pones aquí?">
      {(close) => (
        <>
          <div className="row row--between">
            <h2 style={{ fontSize: 'var(--fs-lg)' }}>¿Qué pones aquí?</h2>
            <button type="button" className="iconbtn iconbtn--sm" onClick={close} aria-label="Cerrar">
              <IconClose />
            </button>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            {formatWeekday(day)}, de {range}.
          </p>
          <WeekSuggestions tasks={suggestions} onPick={onPick} />
          <button type="button" className="btn btn--secondary btn--block" onClick={onNew}>
            <IconPlus size={16} /> Algo nuevo
          </button>
        </>
      )}
    </Sheet>
  )
}
