import { useState } from 'react'
import { ConfirmPrompt } from '@/components/ConfirmPrompt'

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
      <ConfirmPrompt
        title="Tienes cambios sin guardar"
        keepLabel="Seguir editando"
        discardLabel="Descartar"
        onKeep={() => setAsking(false)}
        onDiscard={discard}
      />
    )
  }

  return { guard, prompt }
}
