import { useEffect, useRef } from 'react'

interface CloseWatcherLike {
  onclose: (() => void) | null
  destroy: () => void
}
type CloseWatcherCtor = new () => CloseWatcherLike

/**
 * El botón o gesto "atrás" de Android cierra la hoja en vez de cambiar de
 * pantalla. `close` devuelve false si la hoja decidió seguir abierta.
 */
export function useBackToClose(close: () => boolean): void {
  const closeRef = useRef(close)
  useEffect(() => {
    closeRef.current = close
  })
  useEffect(() => {
    const Ctor = (window as { CloseWatcher?: CloseWatcherCtor }).CloseWatcher
    if (!Ctor) return
    let watcher: CloseWatcherLike | null = null
    const watch = () => {
      watcher = new Ctor()
      watcher.onclose = () => {
        watcher = null
        // Cada vigía sirve una vez: si la hoja sigue abierta, hace falta otro.
        if (!closeRef.current()) watch()
      }
    }
    watch()
    return () => watcher?.destroy()
  }, [])
}
