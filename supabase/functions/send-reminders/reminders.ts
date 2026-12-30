// Lógica pura de los recordatorios (sin imports: sirve a Deno y a Vitest).

export interface PushSub {
  endpoint: string
  p256dh: string
  auth: string
}

/** Dispositivos por persona: las filas las escribe el cliente y no pueden frenar a los demás. */
export const MAX_DEVICES = 10

const PUSH_HOSTS = ['fcm.googleapis.com', 'jmt17.google.com']
const PUSH_DOMAINS = ['.push.apple.com', '.push.services.mozilla.com', '.notify.windows.com']

/** La dirección la escribe el cliente: el servidor solo llama a los servicios push de los navegadores. */
export function isPushEndpoint(endpoint: string): boolean {
  if (!URL.canParse(endpoint)) return false
  const { protocol, hostname, port } = new URL(endpoint)
  return (
    protocol === 'https:' &&
    port === '' &&
    (PUSH_HOSTS.includes(hostname) || PUSH_DOMAINS.some((d) => hostname.endsWith(d)))
  )
}

export function groupByUser(subs: (PushSub & { user_id: string })[]): Map<string, PushSub[]> {
  const byUser = new Map<string, PushSub[]>()
  for (const { user_id, endpoint, p256dh, auth } of subs) {
    if (!isPushEndpoint(endpoint)) continue
    const own = byUser.get(user_id) ?? []
    if (own.length < MAX_DEVICES) own.push({ endpoint, p256dh, auth })
    byUser.set(user_id, own)
  }
  return byUser
}

/** Fecha y minuto del día en la zona de la persona; una zona inválida cuenta como UTC. */
export function localNow(tz: string | null | undefined, now: Date): { date: string; minutes: number } {
  const parts = (timeZone: string) =>
    Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
      })
        .formatToParts(now)
        .map((p) => [p.type, p.value]),
    )
  let p: Record<string, string>
  try {
    p = parts(tz || 'UTC')
  } catch {
    p = parts('UTC')
  }
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) }
}
