import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

/** px desde el borde de la ventana en que la pantalla se desplaza sola. */
const EDGE = 72
/** px por frame del desplazamiento automático, en el borde mismo. */
const SCROLL_STEP = 14
/** px de movimiento antes de considerar que empezó un arrastre (un toque no arrastra). */
const SLOP = 4

interface Drag {
  id: string
  pointerId: number
  row: HTMLElement
  origin: string | null
  startX: number
  startY: number
  startScroll: number
  x: number
  y: number
  moved: boolean
  over: HTMLElement | null
}

/** Zona de destino más interna bajo el puntero que no esté dentro de la fila arrastrada. */
function zoneAt(x: number, y: number, row: HTMLElement): HTMLElement | null {
  for (const el of document.elementsFromPoint(x, y)) {
    if (!(el instanceof HTMLElement) || row.contains(el)) continue
    const zone = el.closest<HTMLElement>('[data-drop]')
    if (zone && !row.contains(zone)) return zone
  }
  return null
}

/**
 * Arrastre de tareas entre zonas declaradas con `data-drop="<destino>"`. Se
 * arrastra por un asa (`handleProps`) dentro de una fila con `data-drag-row`;
 * la fila sigue al dedo por transform y la zona bajo el puntero recibe la clase
 * `drop--over`. Al soltar sobre una zona distinta de la de origen llama
 * `onDrop(id, destino)`; fuera de una zona, la fila vuelve a su lugar.
 */
export function useTaskDrag(onDrop: (id: string, target: string) => void) {
  const drag = useRef<Drag | null>(null)
  const frame = useRef<number | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current)
    },
    [],
  )

  function paint(d: Drag) {
    const dy = d.y - d.startY + (window.scrollY - d.startScroll)
    d.row.style.transform = `translate(${d.x - d.startX}px, ${dy}px)`
    const zone = zoneAt(d.x, d.y, d.row)
    if (zone !== d.over) {
      d.over?.classList.remove('drop--over')
      zone?.classList.add('drop--over')
      d.over = zone
    }
  }

  // Mientras el dedo está cerca del borde, la pantalla sigue desplazándose aunque no se mueva.
  function autoScroll() {
    frame.current = null
    const d = drag.current
    if (!d?.moved) return
    const h = window.innerHeight
    const speed = d.y < EDGE ? -(EDGE - d.y) / EDGE : d.y > h - EDGE ? (d.y - (h - EDGE)) / EDGE : 0
    if (speed === 0) return
    window.scrollBy(0, Math.round(speed * SCROLL_STEP))
    paint(d)
    frame.current = requestAnimationFrame(autoScroll)
  }

  function reset() {
    const d = drag.current
    if (d) {
      d.row.style.transform = ''
      d.row.removeAttribute('data-dragging')
      d.over?.classList.remove('drop--over')
    }
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null
    drag.current = null
    setDraggingId(null)
  }

  function onPointerDown(e: ReactPointerEvent<HTMLElement>, id: string) {
    const row = e.currentTarget.closest<HTMLElement>('[data-drag-row]')
    if (!row || !e.isPrimary || drag.current) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      id,
      pointerId: e.pointerId,
      row,
      origin: row.closest<HTMLElement>('[data-drop]')?.dataset.drop ?? null,
      startX: e.clientX,
      startY: e.clientY,
      startScroll: window.scrollY,
      x: e.clientX,
      y: e.clientY,
      moved: false,
      over: null,
    }
  }

  function onPointerMove(e: ReactPointerEvent<HTMLElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.pointerId) return
    d.x = e.clientX
    d.y = e.clientY
    if (!d.moved) {
      if (Math.hypot(d.x - d.startX, d.y - d.startY) < SLOP) return
      d.moved = true
      d.row.setAttribute('data-dragging', '')
      setDraggingId(d.id)
    }
    paint(d)
    if (frame.current === null) frame.current = requestAnimationFrame(autoScroll)
  }

  function onPointerUp(e: ReactPointerEvent<HTMLElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.pointerId) return
    const target = d.moved ? (d.over?.dataset.drop ?? null) : null
    const { id, origin } = d
    reset()
    if (target && target !== origin) onDrop(id, target)
  }

  return {
    draggingId,
    handleProps: (id: string) => ({
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => onPointerDown(e, id),
      onPointerMove,
      onPointerUp,
      onPointerCancel: reset,
    }),
  }
}
