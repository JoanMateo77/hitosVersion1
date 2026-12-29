import { useState } from 'react'
import { forceSignOut } from '@/services/auth'
import { focusOnMount } from '@/lib/focus'

/** Un enlace inició sesión: la persona confirma que la cuenta es suya antes de ver o escribir nada. */
export function ConfirmAccount({ email, onConfirm }: Readonly<{ email: string; onConfirm: () => void }>) {
  const [leaving, setLeaving] = useState(false)

  return (
    <main className="screen screen--full flow-screen account-flow" style={{ justifyContent: 'center' }}>
      <div className="stack stack--lg center" style={{ width: 'min(380px, 100%)', margin: '0 auto' }}>
        <h1 className="screen__title" tabIndex={-1} ref={focusOnMount}>
          ¿Es tu cuenta?
        </h1>
        <p className="muted">
          Este enlace te abrió la cuenta <strong style={{ overflowWrap: 'anywhere' }}>{email}</strong>. Si no la reconoces, sal:
          lo que escribas ahí lo vería otra persona.
        </p>
        <button type="button" className="btn btn--primary btn--block" disabled={leaving} onClick={onConfirm}>
          Sí, es mía
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--block"
          disabled={leaving}
          onClick={() => {
            setLeaving(true)
            void forceSignOut().finally(() => setLeaving(false))
          }}
        >
          {leaving ? 'Saliendo…' : 'No es mía, salir'}
        </button>
      </div>
    </main>
  )
}
