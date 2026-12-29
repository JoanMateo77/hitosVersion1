import { supabase } from '@/lib/supabase'
import { isUniqueViolation } from '@/lib/errors'

/** Deshace un borrado con el mismo id. Si ya está, un intento anterior entró y se perdió la respuesta. */
export async function restoreRow<T>(table: 'tasks' | 'events' | 'milestones', row: Record<string, unknown> & { id: string }): Promise<T> {
  const { data, error } = await supabase.from(table).insert(row).select('*').single()
  if (!error) return data as T
  if (!isUniqueViolation(error)) throw new Error(error.message)
  const existing = await supabase.from(table).select('*').eq('id', row.id).single()
  if (existing.error) throw new Error(existing.error.message)
  return existing.data as T
}
