import type { PointerEvent as ReactPointerEvent } from 'react'
import { IconGrip } from '@/components/icons'

export interface DragHandleProps {
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void
  onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void
  onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void
  onPointerCancel: () => void
}

/**
 * Asa de arrastre. Solo puntero: con teclado y lector de pantalla la tarea se
 * mueve con los botones de la fila y su hoja, por eso queda fuera del foco.
 */
export function DragHandle(props: Readonly<DragHandleProps>) {
  return (
    <span className="drag-handle" aria-hidden="true" {...props}>
      <IconGrip size={16} />
    </span>
  )
}
