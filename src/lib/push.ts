import { UserMessageError } from '@/lib/errors'
import { supabase } from '@/lib/supabase'

/**
 * Recordatorios push (Fase 5): suscripción del navegador + fila en
 * push_subscriptions. El envío lo hace la Edge Function `send-reminders`
 * (cron cada 5 min) usando la clave VAPID privada del servidor.
 *
 * Limitación conocida: en iPhone solo funciona con la PWA instalada en la
 * pantalla de inicio (iOS 16.4+).
 */

const PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

export function pushSupported(): boolean {
  return (
    Boolean(PUBLIC_KEY) &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + padding).replaceAll('-', '+').replaceAll('_', '/'))
  const arr = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) arr[i] = raw.codePointAt(i) ?? 0
  return arr
}

/** ¿Este navegador ya está suscripto a los avisos de la cuenta con sesión? */
export async function getPushState(): Promise<'on' | 'off' | 'blocked' | 'unsupported'> {
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  const reg = await navigator.serviceWorker.ready
  return withSubscriptionLock(() => checkSubscription(reg))
}

/** Activar suscribe el navegador antes de guardar la fila: comprobar en medio la daría por ajena. */
function withSubscriptionLock<T>(task: () => Promise<T>): Promise<T> {
  return navigator.locks ? (navigator.locks.request('logralo.push', task) as Promise<T>) : task()
}

async function checkSubscription(reg: ServiceWorkerRegistration): Promise<'on' | 'off'> {
  const sub = await reg.pushManager.getSubscription()
  if (!sub) return 'off'
  const user = await sessionUserId()
  // RLS solo devuelve filas propias: sin fila, estos avisos no son de esta cuenta. Sin respuesta no se sabe.
  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('endpoint')
    .eq('endpoint', sub.endpoint)
    .maybeSingle()
  if (error || data) return 'on'
  // Sin sesión la consulta va como anónimo y tampoco trae filas: solo vale con la misma antes y después.
  if (user === null || (await sessionUserId()) !== user) return 'on'
  await sub.unsubscribe().catch(() => false)
  return 'off'
}

async function sessionUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession()
  return data.session?.user.id ?? null
}

/** Pide permiso, suscribe el navegador y guarda la suscripción. */
export async function enablePush(userId: string): Promise<void> {
  if (!pushSupported() || !PUBLIC_KEY) throw new UserMessageError('Este navegador no soporta recordatorios.')
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new UserMessageError('Permiso de notificaciones rechazado.')
  const reg = await navigator.serviceWorker.ready
  await withSubscriptionLock(() => subscribeDevice(reg, userId, PUBLIC_KEY))
}

async function subscribeDevice(reg: ServiceWorkerRegistration, userId: string, publicKey: string): Promise<void> {
  const subscribe = () =>
    reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) })
  const existing = await reg.pushManager.getSubscription()
  let sub = existing ?? (await subscribe())
  let saved = false
  try {
    let rejected = await saveSubscription(userId, sub)
    // El navegador puede conservar la suscripción de otra cuenta, cuya fila RLS no deja sobrescribir.
    if (rejected === RLS_VIOLATION && existing) {
      await existing.unsubscribe()
      sub = await subscribe()
      rejected = await saveSubscription(userId, sub)
    }
    if (rejected !== null) {
      throw new UserMessageError('No pudimos activar los recordatorios. Revisa tu conexión e inténtalo de nuevo.')
    }
    saved = true
  } finally {
    // Sin fila en el servidor no llega ningún aviso: la recién creada no puede figurar como activada.
    if (!saved && sub !== existing) await sub.unsubscribe().catch(() => false)
  }
}

/** Código de Postgres cuando una política RLS rechaza la escritura. */
const RLS_VIOLATION = '42501'

/** null si quedó guardada; si no, el código del error ('' cuando no hubo respuesta). */
async function saveSubscription(userId: string, sub: PushSubscription): Promise<string | null> {
  const json = sub.toJSON()
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new UserMessageError('No se pudo registrar la suscripción.')
  }
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint: json.endpoint,
      p256dh: json.keys.p256dh,
      auth: json.keys.auth,
    },
    { onConflict: 'endpoint' },
  )
  return error ? (error.code ?? '') : null
}

async function dropSubscription(reg: ServiceWorkerRegistration): Promise<void> {
  const sub = await reg.pushManager.getSubscription()
  if (!sub) return
  // A la vez: un servidor que no responde no puede dejar viva la suscripción del navegador.
  await Promise.all([
    sub.unsubscribe().catch(() => false),
    supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint),
  ])
}

/** Borra la suscripción de este navegador (local + servidor). */
export async function disablePush(): Promise<void> {
  if (!pushSupported()) return
  await dropSubscription(await navigator.serviceWorker.ready)
}

/** navigator.serviceWorker.ready puede no resolverse nunca: tope para no colgar el cierre de sesión. */
export const PUSH_REMOVAL_LIMIT_MS = 3000

// Llamar con la sesión aún abierta: la política de push_subscriptions solo deja borrar al dueño.
export async function removeDevicePush(): Promise<void> {
  if (!pushSupported()) return
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, PUSH_REMOVAL_LIMIT_MS)
  })
  const removal = navigator.serviceWorker.ready.then(async (reg) => {
    // Sin esperarlos: los avisos visibles llevan títulos de metas.
    void reg
      .getNotifications?.()
      .then((shown) => shown.forEach((n) => n.close()))
      .catch(() => {})
    await dropSubscription(reg)
  })
  await Promise.race([removal.catch(() => {}), limit])
  clearTimeout(timer)
}

/** Mantiene la zona horaria del perfil al día (el recordatorio llega en TU hora). */
export async function syncTimezone(userId: string): Promise<void> {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (!tz) return
    await supabase.from('profiles').update({ tz }).eq('id', userId).or(`tz.is.null,tz.neq.${tz}`)
  } catch {
    /* no crítico */
  }
}
