import { expectSignIn } from '@/app/linkedAccount'
import { UserMessageError } from '@/lib/errors'
import { removeDevicePush } from '@/lib/push'
import type { Session, User } from '@supabase/supabase-js'
import { AUTH_STORAGE_KEY, supabase } from '@/lib/supabase'
import { sessionCache } from '@/lib/sessionCache'
import { clearSessionData } from '@/lib/sessionLeftovers'
import { deleteAccountPhotos } from '@/services/accountPhotos'

/** Traduce los errores de auth de Supabase a mensajes claros en español. */
function translateAuthError(message: string): string {
  const m = message.toLowerCase()
  if (m.includes('invalid login credentials')) return 'Email o contraseña incorrectos.'
  if (m.includes('user already registered')) return 'Ya existe una cuenta con ese email.'
  if (m.includes('password should be at least')) return 'La contraseña debe tener al menos 6 caracteres.'
  if (m.includes('unable to validate email')) return 'Revisa que el email sea válido.'
  // Supabase responde "Email address ... is invalid" (code email_address_invalid)
  // cuando el dominio o la dirección no le sirven. Antes caía al genérico "algo salió
  // mal", que invitaba a reintentar en vano.
  if (m.includes('email_address_invalid') || (m.includes('email address') && m.includes('invalid')))
    return 'Ese email no es válido. Prueba con otra dirección.'
  if (m.includes('email not confirmed')) return 'Confirma tu email antes de entrar.'
  if (
    m.includes('for security purposes') ||
    m.includes('rate limit') ||
    m.includes('too many requests')
  )
    return 'Demasiados intentos. Espera un momento e inténtalo de nuevo.'
  if (m.includes('network') || m.includes('failed to fetch'))
    return 'Hubo un problema de conexión. Revisa tu internet e inténtalo de nuevo.'
  // Fallback genérico en español: nunca exponemos el mensaje crudo en inglés.
  return 'Algo salió mal. Inténtalo de nuevo en un momento.'
}

/** Crea la cuenta. Indica si quedó pendiente de confirmar email (sin sesión inmediata). */
export async function signUp(
  email: string,
  password: string,
): Promise<{ needsConfirmation: boolean }> {
  // emailRedirectTo fija a dónde vuelve el enlace de confirmación: al origen real
  // de la app, no al "Site URL" por defecto de Supabase (que apuntaba a un puerto
  // equivocado y dejaba al usuario en una página en blanco al confirmar).
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${window.location.origin}/` },
  })
  if (error) throw new UserMessageError(translateAuthError(error.message))
  return { needsConfirmation: data.session === null }
}

/** Reenvía el correo de confirmación a quien se registró y perdió el email. */
export async function resendConfirmation(email: string): Promise<void> {
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo: `${window.location.origin}/` },
  })
  if (error) throw new UserMessageError(translateAuthError(error.message))
}

export async function signIn(email: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new UserMessageError(translateAuthError(error.message))
}

/**
 * Inicio de sesión con Google (OAuth 2 vía Supabase). Redirige al consentimiento
 * de Google y vuelve al origen de la app con la sesión creada; si la cuenta no
 * existía, se crea sola (sin correo de confirmación). Requiere el proveedor
 * Google habilitado en Supabase → Authentication → Providers.
 */
export async function signInWithGoogle(): Promise<void> {
  expectSignIn()
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${window.location.origin}/` },
  })
  if (error) {
    const m = error.message.toLowerCase()
    if (m.includes('provider') && (m.includes('not enabled') || m.includes('disabled')))
      throw new UserMessageError('Entrar con Google no está disponible por ahora. Usa tu email.')
    throw new UserMessageError(translateAuthError(error.message))
  }
}

export async function resetPassword(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}/`,
  })
  if (error) throw new UserMessageError(translateAuthError(error.message))
}

/** Define la contraseña nueva tras entrar por el enlace de recuperación. */
export async function updatePassword(password: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password })
  if (error) throw new UserMessageError(translateAuthError(error.message))
}

export async function signOut(): Promise<void> {
  sessionCache.clear()
  await removeDevicePush()
  const { error } = await supabase.auth.signOut()
  // Si falla, la sesión sigue abierta y sus borradores se conservan.
  if (error) throw new UserMessageError(translateAuthError(error.message))
  clearSessionData()
}

/** Más que PUSH_REMOVAL_LIMIT_MS: da tiempo al cierre normal antes de forzarlo. */
export const SIGN_OUT_LIMIT_MS = 8000

/**
 * Salida que no depende del servidor. Si el cierre normal no responde, los datos de la cuenta se quedan:
 * claimSessionData los aparta cuando entra otra.
 */
export async function forceSignOut(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const closed = await Promise.race([
    signOut().then(
      () => true,
      () => false,
    ),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), SIGN_OUT_LIMIT_MS)
    }),
  ])
  clearTimeout(timer)
  if (!closed) dropStoredSession()
}

/**
 * Borra las fotos, la cuenta y TODOS sus datos (RPC con privilegios del
 * servidor; las tablas hijas caen por ON DELETE CASCADE), limpia el dispositivo
 * y cierra la sesión local.
 */
export async function deleteAccount(): Promise<void> {
  const uid = (await getSession())?.user.id
  if (!uid) throw new UserMessageError('Tu sesión expiró. Vuelve a entrar para eliminar tu cuenta.')
  // Las fotos van primero: sin cuenta ya no hay sesión con la que borrarlas.
  let photos: number
  try {
    photos = await deleteAccountPhotos(uid)
  } catch {
    throw new UserMessageError(
      'No pudimos borrar todas tus fotos, así que tu cuenta no se eliminó (algunas fotos pueden haberse borrado). Revisa tu conexión e inténtalo de nuevo.',
    )
  }
  sessionCache.clear()
  const { error } = await supabase.rpc('delete_my_account')
  if (error) {
    throw new UserMessageError(
      photos > 0
        ? 'Tus fotos ya se borraron, pero no pudimos eliminar tu cuenta. Inténtalo de nuevo.'
        : 'No pudimos eliminar tu cuenta. Inténtalo de nuevo.',
    )
  }
  // Después del RPC: si la cuenta no se borró, sus avisos y borradores se quedan.
  // La fila de push_subscriptions ya cayó en cascada; esto cancela la del navegador.
  await removeDevicePush()
  const closed = await supabase.auth.signOut().then(
    ({ error: signOutError }) => !signOutError,
    () => false,
  )
  clearSessionData()
  if (!closed) dropStoredSession()
}

/** Sin red, signOut conserva la sesión aun con scope 'local': se quita a mano y se recarga. */
function dropStoredSession(): void {
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY)
  } catch {
    /* sin almacenamiento la sesión solo vivía en memoria */
  }
  location.replace('/')
}

export async function getSession(): Promise<Session | null> {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw new UserMessageError(translateAuthError(error.message))
  return data.session
}

/** Suscribe a cambios de sesión (login/logout/refresh). Devuelve un unsubscribe. */
export function onAuthChange(cb: (user: User | null, event: string) => void): () => void {
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    cb(session?.user ?? null, event)
  })
  return () => data.subscription.unsubscribe()
}
