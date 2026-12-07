import { useState } from 'react'
import type { DayBlock } from '@/domain/agenda'
import { formatTime12 } from '@/lib/date'
import { IconChevronRight, IconPlus } from '@/components/icons'
import { AgendaRow, TimeColumn, type AgendaRowHandlers } from '@/screens/calendar/AgendaRow'
import { rowAccent, rowAccentKey } from '@/screens/calendar/rowAccent'
import { rowTitle, type AgendaRowItem } from '@/screens/calendar/agendaItems'
import { countLabel } from '@/lib/plural'

/**
 * Bloque de tiempo con dos o más cosas a la vez. Cerrado: rango, títulos en
 * una línea y un punto de color por cosa. Abierto: una fila por cosa (cada
 * una con su hora) y "Agregar algo a las H:MM". El estado vive aquí; el padre
 * lo resetea con `key` cuando cambia el día.
 */
export function AgendaBlock({
  day,
  block,
  items,
  defaultOpen,
  past,
  onAdd,
  drop,
  ...handlers
}: {
  day: string
  block: DayBlock
  items: AgendaRowItem[]
  defaultOpen: boolean
  past: boolean
  onAdd?: () => void
  /** Destino de arrastre: soltar aquí deja la tarea a la hora del bloque. */
  drop?: string
} & AgendaRowHandlers) {
  const [open, setOpen] = useState(defaultOpen)
  const [mounted, setMounted] = useState(defaultOpen)
  const sessions = items.filter((i) => i.kind === 'session').length
  const first = items.find((i) => i.kind === 'session') ?? items[0]
  const titles = items.map(rowTitle).join(' · ')
  const meta = sessions > 0 ? `${items.length} cosas · ${countLabel(sessions, 'sesión', 'sesiones')}` : `${items.length} cosas`
  // Un punto por COLOR distinto (área de la meta o color del hábito), no por ítem.
  const dots = new Map<string, AgendaRowItem>()
  for (const it of items) {
    const key = rowAccentKey(it)
    if (!dots.has(key)) dots.set(key, it)
  }
  const bodyId = `blk-${day}-${block.key}`
  return (
    <div
      data-drop={drop}
      className={`blk${open ? ' blk--open' : ''}${sessions > 0 ? ' blk--session' : ''}${past ? ' ag-row--past' : ''}`}
      style={rowAccent(first)}
    >
      <button
        type="button"
        className="blk__head"
        onClick={() => {
          setOpen((o) => !o)
          setMounted(true)
        }}
        aria-expanded={open}
        aria-controls={bodyId}
        aria-label={`${open ? 'Plegar' : 'Desplegar'} el bloque de ${formatTime12(block.start)}: ${titles}`}
      >
        <TimeColumn start={block.start} end={block.end} />
        <span className="blk__sum">
          <span className="blk__titles">{titles}</span>
          <span className="blk__meta">
            {meta}
            <span className="blk__dots" aria-hidden="true">
              {[...dots].map(([key, it]) => (
                <span key={key} className="blk__dot" style={rowAccent(it)} />
              ))}
            </span>
          </span>
        </span>
        <span className="blk__chev" aria-hidden="true">
          <IconChevronRight size={18} />
        </span>
      </button>
      <div className="blk__wrap">
        <div className="blk__body" id={bodyId} inert={!open}>
          {mounted && (
            <>
              {items.map((it) => (
                <AgendaRow key={it.key} item={it} past={past} {...handlers} />
              ))}
              {onAdd && (
                <button type="button" className="blk__add" onClick={onAdd}>
                  <IconPlus size={14} /> Agregar algo a las {formatTime12(block.start)}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
