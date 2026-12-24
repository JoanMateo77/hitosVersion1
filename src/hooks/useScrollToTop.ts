import { useEffect, useLayoutEffect } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

/** Hasta cuándo se espera a que la lista tenga alto para volver a su sitio. */
const RESTORE_MS = 1500

/** Posición de cada entrada del historial (por `location.key`). */
const positions = new Map<string, number>()

/**
 * Entrar a una pantalla empieza arriba; volver atrás la deja donde estaba. Como
 * los datos llegan después del montaje, al volver se reintenta hasta que la
 * página tenga alto suficiente o la persona toque la pantalla.
 */
export function useScrollToTop() {
  const { pathname, key } = useLocation()
  const type = useNavigationType()

  useEffect(() => {
    history.scrollRestoration = 'manual'
  }, [])

  useLayoutEffect(() => {
    const target = type === 'POP' ? (positions.get(key) ?? 0) : 0
    window.scrollTo(0, target)
    let frame = 0
    const stop = () => cancelAnimationFrame(frame)
    if (target > 0) {
      const until = performance.now() + RESTORE_MS
      const retry = () => {
        if (Math.abs(window.scrollY - target) <= 1 || performance.now() > until) return
        window.scrollTo(0, target)
        frame = requestAnimationFrame(retry)
      }
      frame = requestAnimationFrame(retry)
      window.addEventListener('pointerdown', stop, { once: true })
      window.addEventListener('wheel', stop, { once: true, passive: true })
    }
    return () => {
      stop()
      window.removeEventListener('pointerdown', stop)
      window.removeEventListener('wheel', stop)
    }
    // Cambiar solo los parámetros (?vista=) no mueve la pantalla.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  // De layout: deja de escuchar antes del salto al inicio de la pantalla nueva,
  // que si no se guardaría como la posición de la que se deja.
  useLayoutEffect(() => {
    const save = () => positions.set(key, window.scrollY)
    if (!positions.has(key)) save()
    window.addEventListener('scroll', save, { passive: true })
    return () => window.removeEventListener('scroll', save)
  }, [key])
}
