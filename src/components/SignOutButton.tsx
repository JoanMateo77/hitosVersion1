import { useState } from 'react'
import { ConfirmPrompt } from '@/components/ConfirmPrompt'
import { hasUnsavedText } from '@/lib/sessionLeftovers'

/** «Cerrar sesión», con aviso previo si cerrar borraría algo escrito. */
export function SignOutButton({
  userId,
  className,
  busy,
  onSignOut,
}: Readonly<{
  userId: string
  className: string
  busy: boolean
  onSignOut: () => void
}>) {
  const [asking, setAsking] = useState(false)

  if (asking) {
    return (
      <ConfirmPrompt
        title="Tienes textos sin guardar"
        detail="Si cierras sesión se borrarán de este dispositivo. Si no hay conexión o el servidor no responde, se conservan para esta cuenta."
        keepLabel="Volver"
        discardLabel="Cerrar sesión"
        onKeep={() => setAsking(false)}
        onDiscard={() => {
          setAsking(false)
          onSignOut()
        }}
      />
    )
  }
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      onClick={() => (hasUnsavedText(userId) ? setAsking(true) : onSignOut())}
    >
      {busy ? 'Cerrando sesión…' : 'Cerrar sesión'}
    </button>
  )
}
