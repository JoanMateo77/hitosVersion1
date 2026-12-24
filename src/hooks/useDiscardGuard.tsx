import { useState } from 'react'

/**
 * Confirmación dentro de una hoja con cambios sin guardar. `guard` va en la
 * `Sheet`; `prompt(forceClose)` se pinta donde la persona lo vea.
 */
export function useDiscardGuard(dirty: boolean) {
  const [asking, setAsking] = useState(false)

  function guard(): boolean {
    if (!dirty) return true
    setAsking(true)
    return false
  }

  function prompt(discard: () => void) {
    if (!asking || !dirty) return null
    return (
      <div className="discard" role="alertdialog" aria-label="Tienes cambios sin guardar">
        <p className="discard__text">Tienes cambios sin guardar</p>
        <div className="discard__actions">
          <button type="button" className="btn btn--secondary" autoFocus onClick={() => setAsking(false)}>
            Seguir editando
          </button>
          <button type="button" className="btn--danger-link" onClick={discard}>
            Descartar
          </button>
        </div>
      </div>
    )
  }

  return { guard, prompt }
}
