/** Tocar la pestaña en la que ya estás sube al inicio, como en iOS. */
export function scrollToStart(): void {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  window.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' })
}
