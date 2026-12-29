import { COVER_BUCKET } from '@/lib/goalCover'
import { supabase } from '@/lib/supabase'

const PHOTO_BUCKETS = ['avatars', COVER_BUCKET] as const
/** Entradas por página al listar y rutas por llamada al borrar. */
const BATCH = 100

/** Todos los archivos bajo `folder`, subcarpetas incluidas (Storage lista un nivel por vez). */
async function listFiles(bucket: string, folder: string): Promise<string[]> {
  const files: string[] = []
  for (let offset = 0; ; offset += BATCH) {
    const { data, error } = await supabase.storage.from(bucket).list(folder, { limit: BATCH, offset })
    // Un bucket que el servidor no tiene no guarda fotos; cualquier otro fallo sí detiene el borrado.
    if (error && /bucket not found/i.test(error.message)) return files
    if (error) throw new Error(error.message)
    for (const entry of data) {
      const path = `${folder}/${entry.name}`
      // Las carpetas llegan sin id.
      if (entry.id === null) files.push(...(await listFiles(bucket, path)))
      else files.push(path)
    }
    if (data.length < BATCH) return files
  }
}

/** Borra las fotos del usuario y devuelve cuántas eran; lanza si queda alguna. */
export async function deleteAccountPhotos(uid: string): Promise<number> {
  let count = 0
  for (const bucket of PHOTO_BUCKETS) {
    const files = await listFiles(bucket, uid)
    if (files.length === 0) continue
    for (let i = 0; i < files.length; i += BATCH) {
      const { error } = await supabase.storage.from(bucket).remove(files.slice(i, i + BATCH))
      if (error) throw new Error(error.message)
    }
    // Lo que la política no deja borrar se omite sin error: solo volver a listar lo confirma.
    if ((await listFiles(bucket, uid)).length > 0) throw new Error(`Quedaron archivos en ${bucket}`)
    count += files.length
  }
  return count
}
