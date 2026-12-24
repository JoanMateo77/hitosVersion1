import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
// Sin claves, un valor VÁLIDO: createClient lanza con la URL vacía.
const clientUrl = url || 'http://localhost:54321'

/** Igual al valor por defecto de supabase-js: si cambia, se cierran todas las sesiones abiertas. */
export const AUTH_STORAGE_KEY = `sb-${new URL(clientUrl.trim()).hostname.split('.')[0]}-auth-token`

/**
 * ¿Están las claves cargadas? La app muestra una pantalla de ayuda en vez de
 * romperse con un error críptico si falta el .env (ver App.tsx).
 */
export const isSupabaseConfigured = Boolean(url && anonKey)

/**
 * Cliente único de Supabase. La sesión se persiste en localStorage, así que el
 * usuario sigue logueado al reabrir la PWA desde la pantalla de inicio.
 *
 * Si faltan las claves usamos placeholders VÁLIDOS (createClient lanzaría con
 * strings vacíos): así la app no crashea al cargar y App.tsx puede mostrar la
 * pantalla de configuración. Sin claves reales nunca se llega a hacer requests.
 */
export const supabase = createClient(
  clientUrl,
  anonKey || 'placeholder-anon-key',
  {
    auth: {
      storageKey: AUTH_STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  },
)
