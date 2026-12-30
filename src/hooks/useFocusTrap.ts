import { useEffect, useRef, useState, type RefObject } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Quién abrió cada modal, para poder volver más atrás cuando uno reemplaza a otro. */
const openers = new WeakMap<HTMLElement, HTMLElement[]>()

/** El elemento con foco y, si vive dentro de otro modal, también quien abrió ese modal. */
function currentOpeners(): HTMLElement[] {
  const active = document.activeElement
  if (!(active instanceof HTMLElement)) return []
  const chain = [active]
  for (let el: HTMLElement | null = active; el; el = el.parentElement) chain.push(...(openers.get(el) ?? []))
  return chain
}

/**
 * Atrapa el foco dentro de `ref` mientras está montado (modales / hojas):
 * cicla con Tab, cierra con Escape y devuelve el foco al elemento previo al cerrar.
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, onClose: () => void): void {
  // El cierre se lee desde un ref: así el efecto corre UNA vez por montaje aunque
  // el caller pase una función nueva en cada render (p. ej. un form que re-renderiza
  // por keystroke). Si `onClose` fuera dependencia, cada tecla re-ejecutaría el efecto:
  // su cleanup devolvería el foco fuera del modal y el setup lo mandaría al primer
  // input — el clásico "escribo una letra y el foco salta".
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  // Al montar, un campo con autoFocus ya se quedó con el foco: se mira antes.
  const [chain] = useState(currentOpeners)

  useEffect(() => {
    const node = ref.current
    if (!node) return
    openers.set(node, chain)

    const items = () =>
      Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null,
      )

    // Si nada del modal tiene el foco aún (sin autoFocus), enfocamos lo primero.
    if (!node.contains(document.activeElement)) items()[0]?.focus()

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCloseRef.current()
        return
      }
      if (e.key !== 'Tab') return
      const focusables = items()
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables.at(-1)
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last?.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }

    node.addEventListener('keydown', onKeyDown)
    return () => {
      node.removeEventListener('keydown', onKeyDown)
      // Si el foco ya está en otro sitio (la hoja que reemplazó a esta), no se toca.
      if (node.isConnected || (document.activeElement && document.activeElement !== document.body)) return
      chain.find((el) => el.isConnected)?.focus()
    }
  }, [ref, chain])
}
