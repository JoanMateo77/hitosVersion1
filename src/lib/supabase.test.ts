import { createClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

/** La clave con la que el cliente lee y escribe la sesión guardada. */
const keyOf = (client: { auth: unknown }) => (client.auth as { storageKey: string }).storageKey

describe('clave de la sesión guardada', () => {
  it.each([
    'https://abcdefghijklmnop.supabase.co',
    'https://abcdefghijklmnop.supabase.co/',
    ' https://auth.example.com ',
    '',
  ])('es la que usa la librería por defecto con «%s»: cambiarla cerraría todas las sesiones', async (url) => {
    vi.stubEnv('VITE_SUPABASE_URL', url)
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon')
    const byDefault = keyOf(createClient(url || 'http://localhost:54321', 'anon'))

    const { supabase, AUTH_STORAGE_KEY } = await import('./supabase')

    expect(AUTH_STORAGE_KEY).toBe(byDefault)
    expect(keyOf(supabase)).toBe(byDefault)
  })
})
