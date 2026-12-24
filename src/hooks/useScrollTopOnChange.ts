import { useLayoutEffect, useRef } from 'react'

/** Sube al inicio cuando cambia el paso de una pantalla que no cambia de ruta. */
export function useScrollTopOnChange(step: string | number) {
  const previous = useRef(step)
  useLayoutEffect(() => {
    if (previous.current === step) return
    previous.current = step
    window.scrollTo(0, 0)
  }, [step])
}
