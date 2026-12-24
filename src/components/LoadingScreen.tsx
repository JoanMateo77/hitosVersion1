import { useContext, useState } from 'react'
import { SignedInContext } from '@/app/session'
import { forceSignOut } from '@/services/auth'

interface LoadingScreenProps {
  error?: string | null
}

/** Pantalla de carga a pantalla completa; muestra el error si algo falló.
 *  Spinner = tres puntos verdes en stagger, los hitos del camino caminando. */
export function LoadingScreen({ error }: Readonly<LoadingScreenProps>) {
  const signedIn = useContext(SignedInContext)
  const [leaving, setLeaving] = useState(false)

  function signOut() {
    setLeaving(true)
    void forceSignOut()
  }

  return (
    <div className="screen loading-screen">
      {error ? (
        <div className="stack center" style={{ maxWidth: 320, alignItems: 'center' }}>
          <p className="muted">{error}</p>
          <button className="btn btn--ghost" onClick={() => window.location.reload()}>
            Reintentar
          </button>
          {signedIn && (
            <button type="button" className="btn btn--link" disabled={leaving} onClick={signOut}>
              {leaving ? 'Cerrando sesión…' : 'Cerrar sesión'}
            </button>
          )}
        </div>
      ) : (
        <output className="spinner" aria-label="Cargando">
          <span />
          <span />
          <span />
        </output>
      )}
    </div>
  )
}
