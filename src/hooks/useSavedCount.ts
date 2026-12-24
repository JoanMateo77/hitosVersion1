import { useCallback, useEffect, useRef, useState } from 'react'

const SAVE_DELAY_MS = 500

/**
 * Contador que se guarda solo: junta los toques seguidos en una escritura y
 * guarda lo pendiente al ocultar la app o salir. Si una falla no se avisa: el
 * cierre de la sesión vuelve a mandar el valor completo.
 */
export function useSavedCount(save: (value: number) => Promise<unknown>) {
  const [count, setCount] = useState(0)
  const pending = useRef<{ value: number; timer: number } | null>(null)
  const saveRef = useRef(save)
  useEffect(() => {
    saveRef.current = save
  })

  const cancel = useCallback(() => {
    if (pending.current) window.clearTimeout(pending.current.timer)
    pending.current = null
  }, [])

  const flush = useCallback(() => {
    const value = pending.current?.value
    cancel()
    if (value !== undefined) saveRef.current(value).catch(() => {})
  }, [cancel])

  const change = useCallback(
    (value: number) => {
      setCount(value)
      cancel()
      pending.current = { value, timer: window.setTimeout(flush, SAVE_DELAY_MS) }
    },
    [cancel, flush],
  )

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      flush()
    }
  }, [flush])

  return { count, setCount, change, cancel }
}
