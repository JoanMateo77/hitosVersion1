/** Lectura defensiva del JSON que llega de la IA o del cliente. Corre también en el servidor. */

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  v != null && typeof v === 'object' && !Array.isArray(v)

export function cleanText(v: unknown, max = 200): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

/** "HH:MM" válida, o null. */
export function readTime(v: unknown): string | null {
  return typeof v === 'string' && HHMM.test(v) ? v : null
}
