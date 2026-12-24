import { useEffect } from 'react'

/** Mantiene la pantalla encendida mientras `active`. Sin soporte o sin batería, no hace nada. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return
    let cancelled = false
    let lock: WakeLockSentinel | null = null

    async function acquire() {
      if (document.visibilityState !== 'visible') return
      const next = await navigator.wakeLock.request('screen').catch(() => null)
      if (cancelled) void next?.release()
      else lock = next
    }

    // El sistema suelta el bloqueo al ocultar la app: al volver hay que pedirlo otra vez.
    const onVisibility = () => void acquire()
    void acquire()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      void lock?.release()
    }
  }, [active])
}
