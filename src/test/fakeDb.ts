/**
 * Supabase en memoria para los tests: guarda filas de verdad, así se afirma sobre
 * lo que quedó en la base y no sobre qué métodos se llamaron.
 */
type Row = Record<string, unknown>
type DbError = { code?: string; message: string }
type Result = { data: unknown; error: DbError | null }

export const OFFLINE: DbError = { message: 'TypeError: Failed to fetch' }

/** Columnas que la base rellena sola cuando el insert no las manda. */
const DEFAULTS: Record<string, Row> = {
  notes: { title: null, items: null, goal_id: null, area: null, pinned: false, archived_at: null },
  tasks: { goal_id: null, status: 'pending', done_at: null },
}

export function createFakeDb() {
  const tables = new Map<string, Row[]>()
  let failure: DbError | null = null
  let viewer: string | null = null
  let sessionUser: string | null = 'user-a'
  const visible = (row: Row) => viewer === null || row.user_id === viewer
  let gate: Promise<void> = Promise.resolve()
  let nextId = 0
  let clock = 0
  let beforeUpdate: (() => void) | null = null

  const rows = (table: string): Row[] => {
    if (!tables.has(table)) tables.set(table, [])
    return tables.get(table)!
  }
  // Cada escritura avanza el reloj: dos filas nunca comparten fecha.
  const stamp = () => new Date(Date.UTC(2026, 0, 1, 0, 0, ++clock)).toISOString()

  function query(table: string) {
    let op: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select'
    let payload: Row = {}
    let conflict = 'id'
    let one: 'single' | 'maybe' | null = null
    const filters: ((row: Row) => boolean)[] = []

    function apply(): Result {
      if (failure) return { data: null, error: failure }
      if (op === 'update') {
        beforeUpdate?.()
        beforeUpdate = null
      }
      let hit = rows(table).filter((row) => visible(row) && filters.every((f) => f(row)))
      if (op === 'insert') {
        const at = stamp()
        if (rows(table).some((r) => r.id !== undefined && r.id === payload.id))
          return { data: null, error: { code: '23505', message: 'duplicate key' } }
        const row = { id: `${table}-${++nextId}`, created_at: at, updated_at: at, ...DEFAULTS[table], ...payload }
        rows(table).push(row)
        hit = [row]
      } else if (op === 'upsert') {
        const found = rows(table).find((row) => row[conflict] === payload[conflict])
        if (found && !visible(found)) return { data: null, error: { code: '42501', message: 'row-level security' } }
        if (found) Object.assign(found, payload)
        else rows(table).push({ id: `${table}-${++nextId}`, ...payload })
        hit = []
      } else if (op === 'update') {
        hit.forEach((row) => Object.assign(row, payload))
      } else if (op === 'delete') {
        tables.set(table, rows(table).filter((row) => !hit.includes(row)))
      }
      const copy = hit.map((row) => ({ ...row }))
      if (one === null) return { data: copy, error: null }
      if (one === 'single' && copy.length !== 1) return { data: null, error: { code: 'PGRST116', message: 'no rows' } }
      return { data: copy[0] ?? null, error: null }
    }

    const chain = {
      select: () => chain,
      order: () => chain,
      insert: (value: Row) => ((op = 'insert'), (payload = value), chain),
      update: (value: Row) => ((op = 'update'), (payload = value), chain),
      delete: () => ((op = 'delete'), chain),
      upsert: (value: Row, options?: { onConflict?: string }) => (
        (op = 'upsert'), (payload = value), (conflict = options?.onConflict ?? 'id'), chain
      ),
      eq: (column: string, value: unknown) => (filters.push((r) => r[column] === value), chain),
      single: () => ((one = 'single'), gate.then(apply)),
      maybeSingle: () => ((one = 'maybe'), gate.then(apply)),
      then: <T>(resolve: (result: Result) => T, reject?: (reason: unknown) => T) => gate.then(apply).then(resolve, reject),
    }
    return chain
  }

  return {
    client: {
      from: query,
      auth: {
        getSession: async () => ({ data: { session: sessionUser ? { user: { id: sessionUser } } : null }, error: null }),
      },
    },
    /** Quién tiene sesión; null = las peticiones salen sin ella. */
    signedInAs(userId: string | null) {
      sessionUser = userId
    },
    rows,
    seed(table: string, ...seeded: Row[]) {
      rows(table).push(...seeded.map((row) => ({ ...row })))
    },
    /** Desde ahora toda consulta responde este error (null = vuelve a funcionar). */
    fail(error: DbError | null) {
      failure = error
    },
    /** Como RLS por `user_id`: desde ahora las filas ajenas no se ven ni se sobrescriben. */
    actAs(userId: string | null) {
      viewer = userId
    },
    /** Lo que otro dispositivo hace justo antes de que llegue el próximo update. */
    beforeNextUpdate(change: () => void) {
      beforeUpdate = change
    },
    /** Retiene las respuestas hasta llamar a la función devuelta. */
    hold(): () => void {
      let release = () => {}
      gate = new Promise<void>((resolve) => (release = resolve))
      return release
    },
    reset() {
      tables.clear()
      failure = null
      beforeUpdate = null
      viewer = null
      sessionUser = 'user-a'
      gate = Promise.resolve()
      nextId = 0
      clock = 0
    },
  }
}
