/** Lo que se perdería al recargar: texto sin enviar, una hoja abierta o un flujo a pantalla completa. */
function hasWorkOnScreen(): boolean {
  if (document.querySelector('[role="dialog"], .flow-screen')) return true
  const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'textarea, input:not([type="checkbox"], [type="radio"], [type="range"], [type="file"])',
  )
  return [...fields].some((field) => field.value !== '')
}

/**
 * Pone la versión nueva de la app sin interrumpir: se activa y recarga al dejar la app
 * (otra pestaña, otra app, pantalla apagada) y solo si no hay nada a medias.
 */
export async function watchAppUpdates(
  container: ServiceWorkerContainer,
  reload: () => void = () => window.location.reload(),
): Promise<void> {
  // Sin controlador previo es la primera instalación: no hay versión vieja que reemplazar.
  if (!container.controller) {
    await container.register('/sw.js')
    return
  }
  let activated = false
  let registration: ServiceWorkerRegistration | null = null

  function applyIfIdle() {
    if (document.visibilityState !== 'hidden' || hasWorkOnScreen()) return
    if (activated) reload()
    else registration?.waiting?.postMessage({ type: 'SKIP_WAITING' })
  }

  // Al activarse aquí o en otra pestaña: cada una recarga en su propio momento.
  container.addEventListener('controllerchange', () => {
    activated = true
    applyIfIdle()
  })
  document.addEventListener('visibilitychange', applyIfIdle)
  registration = await container.register('/sw.js')
  registration.addEventListener('updatefound', () => {
    registration?.installing?.addEventListener('statechange', applyIfIdle)
  })
}
