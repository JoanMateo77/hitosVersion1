import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type AnimationEvent as ReactAnimationEvent,
  type CSSProperties,
  type FormEventHandler,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { useBackToClose } from '@/hooks/useBackToClose'
import { useFocusTrap } from '@/hooks/useFocusTrap'
import { useKeyboardInset } from '@/hooks/useKeyboardInset'
import { dragVelocity, shouldDismiss, type DragSample } from '@/domain/sheetDrag'

/**
 * Red de seguridad: si `animationend` no llega (pestaña en segundo plano, el
 * panel se oculta a mitad de camino), la hoja se desmonta igual.
 */
const CLOSE_FALLBACK_MS = 600

/**
 * Hoja inferior con la misma gramática para toda la app: entra desde abajo,
 * SALE animada (no desaparece en cero frames), se arrastra desde el grabber,
 * atrapa el foco, cierra con Escape y bloquea el scroll del fondo.
 *
 * `children` recibe `close()`: es el cierre que anima y recién al terminar
 * llama a `onClose`. Los botones que guardan y hacen que el padre desmonte la
 * hoja siguen llamando a sus propios callbacks (ahí no hay nada que animar).
 */
export function Sheet({
  onClose,
  label,
  panelClassName = 'stack stack--lg',
  as = 'div',
  style,
  onSubmit,
  side = false,
  guard,
  children,
}: Readonly<{
  onClose: () => void
  /** aria-label del diálogo: el mismo texto del <h2> de la hoja. */
  label: string
  panelClassName?: string
  as?: 'div' | 'form'
  /** Estilos del panel (p. ej. el acento de nicho). */
  style?: CSSProperties
  onSubmit?: FormEventHandler<HTMLFormElement>
  /** En escritorio entra como panel lateral derecho (chat del coach). */
  side?: boolean
  /**
   * Se consulta antes de cerrar por fondo, Escape, arrastre o `close()`. Si
   * devuelve false la hoja sigue abierta (p. ej. para confirmar dentro de ella);
   * `forceClose`, el segundo argumento de children, cierra sin preguntar.
   */
  guard?: () => boolean
  /** Recibe `close()` para los botones propios de la hoja. */
  children: (close: () => void, forceClose: () => void) => ReactNode
}>) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const panelRef = useRef<HTMLElement | null>(null)
  useKeyboardInset(rootRef)
  // Un callback estable sirve al <div> y al <form> sin castear el ref.
  const setPanel = useCallback((node: HTMLElement | null) => {
    panelRef.current = node
  }, [])
  const [closing, setClosing] = useState(false)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  // Antes del pintado: si no, un Escape justo después de que aparece un cambio
  // consulta la guarda del render anterior y cierra sin preguntar.
  const guardRef = useRef(guard)
  useLayoutEffect(() => {
    guardRef.current = guard
  })
  const forceClose = useCallback(() => setClosing(true), [])
  const tryClose = useCallback(() => {
    if (guardRef.current && !guardRef.current()) return false
    setClosing(true)
    return true
  }, [])
  const close = useCallback(() => {
    tryClose()
  }, [tryClose])
  useBackToClose(tryClose)
  // Escape cierra por el mismo camino que el botón ✕: animando.
  useFocusTrap(panelRef, close)

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  useEffect(() => {
    if (!closing) return
    const t = window.setTimeout(() => onCloseRef.current(), CLOSE_FALLBACK_MS)
    return () => window.clearTimeout(t)
  }, [closing])

  // Arrastre desde el grabber: el panel sigue al dedo; soltar lejos cierra,
  // cerca vuelve a su sitio con la transición. El gesto nace en el grabber —un
  // elemento real con touch-action: none— y no en el panel, que scrollea con
  // pan-y: si no, iOS se queda el gesto y cancela el puntero antes de empezar.
  const drag = useRef<{ startY: number; dy: number; samples: DragSample[] } | null>(null)

  function onPointerDown(e: ReactPointerEvent<HTMLElement>) {
    if (closing || !e.isPrimary) return
    drag.current = { startY: e.clientY, dy: 0, samples: [{ t: e.timeStamp, y: e.clientY }] }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  function onPointerMove(e: ReactPointerEvent<HTMLElement>) {
    const panel = panelRef.current
    if (!drag.current || !panel) return
    // Solo hacia abajo: tirar hacia arriba no estira la hoja.
    drag.current.dy = Math.max(0, e.clientY - drag.current.startY)
    drag.current.samples.push({ t: e.timeStamp, y: e.clientY })
    panel.style.transition = 'none'
    panel.style.transform = `translateY(${drag.current.dy}px)`
  }

  function onPointerUp(e: ReactPointerEvent<HTMLElement>) {
    const panel = panelRef.current
    if (!drag.current) return
    const { dy, samples } = drag.current
    drag.current = null
    if (panel) panel.style.transition = ''
    // Si cierra, el transform inline queda como punto de partida de sheet-down.
    // Un gesto que el sistema cancela no expresa intención: la hoja vuelve.
    const dismiss = e.type === 'pointerup' && shouldDismiss(dy, dragVelocity(samples, e.timeStamp))
    if (!(dismiss && tryClose()) && panel) panel.style.transform = ''
  }

  function onAnimationEnd(e: ReactAnimationEvent<HTMLElement>) {
    // Ignoramos las animaciones de los hijos que burbujean hasta el panel.
    if (!closing || e.target !== e.currentTarget) return
    if (e.animationName !== 'sheet-down' && e.animationName !== 'coach-side-out') return
    onCloseRef.current()
  }

  const panelProps = {
    className: `sheet__panel ${panelClassName}`,
    style,
    onAnimationEnd,
  }

  const grabber = (
    <div
      className="sheet__grabber"
      aria-hidden="true"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    />
  )

  return (
    <div
      ref={rootRef}
      className={`sheet${side ? ' sheet--side' : ''}${closing ? ' sheet--closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      {/* Botón nativo (clic o toque fuera cierra); fuera del orden de Tab porque
          Escape y el botón de cerrar ya cubren el teclado. */}
      <button type="button" className="sheet__backdrop" aria-label="Cerrar" tabIndex={-1} onClick={close} />
      {as === 'form' ? (
        <form ref={setPanel} {...panelProps} onSubmit={onSubmit}>
          {grabber}
          {children(close, forceClose)}
        </form>
      ) : (
        <div ref={setPanel} {...panelProps}>
          {grabber}
          {children(close, forceClose)}
        </div>
      )}
    </div>
  )
}
