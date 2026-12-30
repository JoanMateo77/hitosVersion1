/**
 * Supabase en memoria para los tests: guarda filas de verdad, así se afirma sobre
 * lo que quedó en la base y no sobre qué métodos se llamaron.
 */
type Row = Record<string, unknown>
type DbError = { code?: string; message: string }
type Result = { data: unknown; error: DbError | null }

export const OFFLINE: DbError = { message: 'TypeError: Failed to fetch' }

/** Tope de filas por respuesta de PostgREST en Supabase. */
const MAX_ROWS = 1000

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
  let beforeMatching: { when: (patch: Row) => boolean; change: () => void } | null = null
  let loseInsert = false
  const uniques = new Map<string, (rows: Row[]) => boolean>()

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
    let span: [number, number] | null = null
    const filters: ((row: Row) => boolean)[] = []
    const orders: { column: string; dir: 1 | -1; nullsFirst: boolean }[] = []

    function byOrders(a: Row, b: Row): number {
      for (const { column, dir, nullsFirst } of orders) {
        const [x, y] = [a[column] ?? null, b[column] ?? null]
        if (x === y) continue
        if (x === null || y === null) return (x === null) === nullsFirst ? -1 : 1
        return (x < y ? -1 : 1) * dir
      }
      return 0
    }

    function apply(): Result {
      if (failure) return { data: null, error: failure }
      if (op === 'update') {
        beforeUpdate?.()
        beforeUpdate = null
        if (beforeMatching?.when(payload)) beforeMatching.change()
      }
      let hit = rows(table).filter((row) => visible(row) && filters.every((f) => f(row)))
      if (op === 'insert') {
        const at = stamp()
        if (rows(table).some((r) => r.id !== undefined && r.id === payload.id))
          return { data: null, error: { code: '23505', message: 'duplicate key' } }
        const row = { id: `${table}-${++nextId}`, created_at: at, updated_at: at, ...DEFAULTS[table], ...payload }
        rows(table).push(row)
        hit = [row]
        if (loseInsert) {
          loseInsert = false
          return { data: null, error: OFFLINE }
        }
      } else if (op === 'upsert' && Array.isArray(payload)) {
        const key = (row: Row) => conflict.split(',').map((c) => row[c]).join()
        for (const row of payload as Row[]) {
          if (!rows(table).some((r) => key(r) === key(row))) rows(table).push({ id: `${table}-${++nextId}`, ...DEFAULTS[table], ...row })
        }
        hit = []
      } else if (op === 'upsert') {
        const found = rows(table).find((row) => row[conflict] === payload[conflict])
        if (found && !visible(found)) return { data: null, error: { code: '42501', message: 'row-level security' } }
        if (found) Object.assign(found, payload)
        else rows(table).push({ id: `${table}-${++nextId}`, ...payload })
        hit = []
      } else if (op === 'update') {
        const before = hit.map((row) => ({ ...row }))
        hit.forEach((row) => Object.assign(row, payload))
        if (uniques.get(table)?.(rows(table)) === false) {
          hit.forEach((row, i) => Object.assign(row, before[i]))
          return { data: null, error: { code: '23505', message: 'duplicate key' } }
        }
      } else if (op === 'delete') {
        tables.set(table, rows(table).filter((row) => !hit.includes(row)))
      }
      if (op === 'select' && orders.length > 0) hit.sort(byOrders)
      const [from, to] = span ?? [0, Infinity]
      const copy = hit.slice(from, Math.min(to + 1, from + MAX_ROWS)).map((row) => ({ ...row }))
      if (one === null) return { data: copy, error: null }
      if (one === 'single' && copy.length !== 1) return { data: null, error: { code: 'PGRST116', message: 'no rows' } }
      return { data: copy[0] ?? null, error: null }
    }

    const chain = {
      select: () => chain,
      // Como en PostgREST: sin `nullsFirst`, los nulos van al final en ascendente y al principio en descendente.
      order: (column: string, { ascending = true, nullsFirst = !ascending }: { ascending?: boolean; nullsFirst?: boolean } = {}) => (
        orders.push({ column, dir: ascending ? 1 : -1, nullsFirst }), chain
      ),
      range: (from: number, to: number) => ((span = [from, to]), chain),
      insert: (value: Row) => ((op = 'insert'), (payload = value), chain),
      update: (value: Row) => ((op = 'update'), (payload = value), chain),
      delete: () => ((op = 'delete'), chain),
      upsert: (value: Row, options?: { onConflict?: string }) => (
        (op = 'upsert'), (payload = value), (conflict = options?.onConflict ?? 'id'), chain
      ),
      eq: (column: string, value: unknown) => (filters.push((r) => r[column] === value), chain),
      // Como en SQL: `null <> x` no es verdadero.
      neq: (column: string, value: unknown) => (filters.push((r) => (r[column] ?? null) !== null && r[column] !== value), chain),
      /** Solo `columna.is.null` y `columna.neq.valor`, que es lo que usa la app. */
      or: (expression: string) => {
        const tests = expression.split(',').map((part) => {
          const [column, op, ...value] = part.split('.')
          return (r: Row) => (op === 'is' ? (r[column] ?? null) === null : (r[column] ?? null) !== null && r[column] !== value.join('.'))
        })
        return filters.push((r) => tests.some((t) => t(r))), chain
      },
      is: (column: string, value: null) => (filters.push((r) => (r[column] ?? null) === value), chain),
      not: (column: string, _is: 'is', value: null) => (filters.push((r) => (r[column] ?? null) !== value), chain),
      in: (column: string, values: unknown[]) => (filters.push((r) => values.includes(r[column])), chain),
      lt: (column: string, value: string) => (filters.push((r) => String(r[column]) < value), chain),
      gte: (column: string, value: string) => (filters.push((r) => String(r[column]) >= value), chain),
      lte: (column: string, value: string) => (filters.push((r) => String(r[column]) <= value), chain),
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
    /** Lo mismo, pero antes de cada update que cumpla `when`. */
    beforeUpdateWhere(when: (patch: Row) => boolean, change: () => void) {
      beforeMatching = { when, change }
    },
    /** El próximo insert llega a la base, pero su respuesta se pierde. */
    loseNextInsertResponse() {
      loseInsert = true
    },
    /** Índice único parcial: un update que deje la tabla sin cumplir `holds` se rechaza con 23505. */
    unique(table: string, holds: (rows: Row[]) => boolean) {
      uniques.set(table, holds)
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
      beforeMatching = null
      uniques.clear()
      loseInsert = false
      viewer = null
      sessionUser = 'user-a'
      gate = Promise.resolve()
      nextId = 0
      clock = 0
    },
  }
}
