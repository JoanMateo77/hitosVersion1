type PostgrestCode = { code?: string } | null

/** La columna aún no existe en la base (una migración sin aplicar). */
export function isMissingColumn(error: PostgrestCode): boolean {
  return error?.code === '42703' || error?.code === 'PGRST204'
}

/** La tabla aún no existe en la base (una migración sin aplicar). */
export function isMissingTable(error: PostgrestCode): boolean {
  return error?.code === '42P01' || error?.code === 'PGRST205'
}
