/** px arrastrados hacia abajo que cierran la hoja al soltar. */
const DISMISS_AT = 80
/** px/ms: un tirón así de rápido decide por sí solo, sin importar la distancia. */
const FLICK = 0.5
/** Solo cuenta el final del gesto: antes del último tramo el dedo pudo ir a otro ritmo. */
const WINDOW_MS = 100

export interface DragSample {
  t: number
  y: number
}

/** Velocidad vertical (px/ms, positiva hacia abajo) al soltar en `now`. */
export function dragVelocity(samples: DragSample[], now: number): number {
  const recent = samples.filter((s) => now - s.t <= WINDOW_MS)
  if (recent.length < 2) return 0
  const first = recent[0]
  const last = recent[recent.length - 1]
  return last.t === first.t ? 0 : (last.y - first.y) / (last.t - first.t)
}

/** ¿Soltar aquí cierra la hoja? Manda la intención (velocidad) y luego la distancia. */
export function shouldDismiss(dy: number, velocity: number): boolean {
  if (Math.abs(velocity) >= FLICK) return velocity > 0
  return dy > DISMISS_AT
}
