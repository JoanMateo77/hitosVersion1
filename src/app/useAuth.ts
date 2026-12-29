import { useCallback, useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { removeDevicePush } from '@/lib/push'
import { sessionCache } from '@/lib/sessionCache'
import { claimNoteSaves } from '@/lib/noteSaves'
import { arrivedByLink, isAccountToConfirm, setAccountToConfirm } from '@/app/linkedAccount'
import { claimSessionData } from '@/lib/sessionLeftovers'
import { getSession, onAuthChange } from '@/services/auth'

// Al cargar el módulo: supabase-js borra el hash en cuanto procesa el enlace.
if (typeof window !== 'undefined' && arrivedByLink(window.location.hash)) setAccountToConfirm(true)

export interface AuthState {
  user: User | null
  loading: boolean
  /** true si la sesión entró por el enlace de "olvidé mi contraseña". */
  recovery: boolean
  clearRecovery: () => void
  /** true si la sesión entró por un enlace y la persona aún no dijo que la cuenta es suya. */
  unconfirmed: boolean
  confirmAccount: () => void
}

/** Estado de autenticación: sesión actual + suscripción a cambios (login/logout). */
export function useAuth(): AuthState {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [recovery, setRecovery] = useState(false)
  const [unconfirmed, setUnconfirmed] = useState(false)

  useEffect(() => {
    let active = true

    // Antes de setUser: las pantallas leen sus borradores y la caché al montarse.
    const enter = (next: User | null) => {
      sessionCache.claim(next?.id ?? null)
      claimNoteSaves(next?.id ?? null)
      // Si el dispositivo era de otra cuenta, sus avisos no deben llegarle a esta.
      if (next && claimSessionData(next.id)) void removeDevicePush()
      if (!next) setAccountToConfirm(false)
      setUnconfirmed(isAccountToConfirm())
      setUser(next)
    }

    getSession()
      .then((session) => {
        if (active) enter(session?.user ?? null)
      })
      .catch(() => {
        if (active) setUser(null)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    const unsubscribe = onAuthChange((nextUser, event) => {
      if (!active) return
      enter(nextUser)
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const clearRecovery = useCallback(() => setRecovery(false), [])

  const confirmAccount = useCallback(() => {
    setAccountToConfirm(false)
    setUnconfirmed(false)
  }, [])

  return { user, loading, recovery, clearRecovery, unconfirmed, confirmAccount }
}
