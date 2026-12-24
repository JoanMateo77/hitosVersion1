import { useLayoutEffect, type RefObject } from 'react'

/** Menos que esto es la barra del navegador, no un teclado. */
const KEYBOARD_MIN = 120

/**
 * Deja en `ref` cuánto tapa el teclado (`--kb`) y el alto que queda a la vista
 * (`--vvh`). iOS no encoge el layout ni `dvh` al abrir el teclado: solo
 * `visualViewport` lo dice, y sin esto lo que va anclado abajo queda debajo.
 */
export function useKeyboardInset(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const vv = window.visualViewport
    const node = ref.current
    if (!vv || !node) return
    const update = () => {
      // Con zoom de pellizco el viewport también se achica, sin teclado.
      const covered = vv.scale > 1.01 ? 0 : window.innerHeight - vv.height - vv.offsetTop
      const open = vv.scale <= 1.01 && window.innerHeight - vv.height > KEYBOARD_MIN
      if (open) {
        node.style.setProperty('--kb', `${Math.max(0, Math.round(covered))}px`)
        node.style.setProperty('--vvh', `${Math.round(vv.height)}px`)
        node.dataset.keyboard = 'open'
      } else {
        node.style.removeProperty('--kb')
        node.style.removeProperty('--vvh')
        delete node.dataset.keyboard
      }
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [ref])
}
