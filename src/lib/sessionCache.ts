/**
 * Cache en memoria por sesión: vive mientras la pestaña esté abierta; una recarga
 * completa lo vacía. Guarda instantáneas de datos de pantalla para pintarlas al
 * instante al volver, sin skeleton (ver useCachedData).
 *
 * Las claves incluyen el userId (p. ej. `goals:{userId}`), así que nunca se mezclan
 * datos entre cuentas. Además se vacía al cerrar sesión y al cambiar de cuenta.
 */
const store = new Map<string, unknown>()
let owner: string | null = null

export const sessionCache = {
  get<T>(key: string): T | undefined {
    return store.get(key) as T | undefined
  },
  set<T>(key: string, value: T): void {
    store.set(key, value)
  },
  has(key: string): boolean {
    return store.has(key)
  },
  delete(key: string): void {
    store.delete(key)
  },
  clear(): void {
    store.clear()
  },
  /** La sesión puede cambiar sin pasar por signOut (caducidad u otra pestaña). */
  claim(userId: string | null): void {
    if (userId === owner) return
    store.clear()
    owner = userId
  },
}
