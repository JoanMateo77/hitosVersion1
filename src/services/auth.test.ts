import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionCache } from '@/lib/sessionCache'

type Bucket = 'avatars' | 'goal-covers'

const files: Record<Bucket, Set<string>> = { avatars: new Set(), 'goal-covers': new Set() }
const log: string[] = []
const fail: { missing?: Bucket; list?: Bucket; remove?: (path: string) => boolean; silent?: boolean; rpc?: boolean } = {}
let uid: string | null = 'u1'
let stored = new Map<string, string>()

/** Como Storage: lista un solo nivel, las subcarpetas llegan con id null y como mucho `limit` entradas. */
function bucket(id: Bucket) {
  return {
    list: async (prefix: string, { limit, offset }: { limit: number; offset: number }) => {
      if (fail.missing === id) return { data: null, error: { message: 'Bucket not found' } }
      if (fail.list === id) return { data: null, error: { message: 'boom' } }
      const entries = new Map<string, string | null>()
      for (const path of [...files[id]].sort()) {
        if (!path.startsWith(`${prefix}/`)) continue
        const [name, ...rest] = path.slice(prefix.length + 1).split('/')
        entries.set(name, rest.length > 0 ? null : path)
      }
      const data = [...entries].slice(offset, offset + limit).map(([name, fileId]) => ({ name, id: fileId }))
      return { data, error: null }
    },
    remove: async (paths: string[]) => {
      log.push(`remove:${id}`)
      for (const path of paths) {
        if (!fail.remove?.(path)) files[id].delete(path)
        else if (!fail.silent) return { data: null, error: { message: 'boom' } }
      }
      return { data: [], error: null }
    },
  }
}

const auth = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  getSession: vi.fn(),
}))
const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({
  AUTH_STORAGE_KEY: 'sb-test-auth-token',
  supabase: { auth, rpc, storage: { from: (id: Bucket) => bucket(id) } },
}))

const device = vi.hoisted(() => ({ removeDevicePush: vi.fn(), clearSessionData: vi.fn() }))
vi.mock('@/lib/push', () => ({ removeDevicePush: device.removeDevicePush }))
vi.mock('@/lib/sessionLeftovers', () => ({ clearSessionData: device.clearSessionData }))

const { SIGN_OUT_LIMIT_MS, deleteAccount, forceSignOut, signIn, signOut } = await import('./auth')

const deleted = () => log.includes('rpc:delete_my_account')
const remaining = () => [...files.avatars, ...files['goal-covers']]

beforeEach(() => {
  files.avatars = new Set(['u1/avatar.jpg', 'u2/avatar.jpg'])
  files['goal-covers'] = new Set(['u1/g1-1.webp', 'u2/g9-1.webp'])
  log.length = 0
  delete fail.missing
  delete fail.list
  delete fail.remove
  delete fail.silent
  delete fail.rpc
  uid = 'u1'
  vi.resetAllMocks()
  auth.getSession.mockImplementation(async () => ({
    data: { session: uid ? { user: { id: uid } } : null },
    error: null,
  }))
  auth.signOut.mockImplementation(async () => (log.push('signOut'), { error: null }))
  rpc.mockImplementation(async (name: string) => {
    log.push(`rpc:${name}`)
    return { error: fail.rpc ? { message: 'boom' } : null }
  })
  sessionCache.set('goals:user-a', ['meta privada'])
  stored = new Map([['sb-test-auth-token', 'token'], ['hito-theme', 'dark']])
  vi.stubGlobal('localStorage', { removeItem: (key: string) => void stored.delete(key) })
  vi.stubGlobal('location', { replace: (url: string) => void log.push(`replace:${url}`) })
})

afterEach(() => vi.unstubAllGlobals())

describe('cerrar sesión y borrar la cuenta', () => {
  it('cerrar sesión vacía los datos en memoria aunque el servidor falle', async () => {
    auth.signOut.mockResolvedValue({ error: { message: 'Failed to fetch' } })
    await expect(signOut()).rejects.toThrow()
    expect(sessionCache.has('goals:user-a')).toBe(false)
  })

  it('si el borrado de la cuenta falla, no cierra la sesión como si se hubiera borrado', async () => {
    rpc.mockResolvedValue({ error: { message: 'Failed to fetch' } })
    await expect(deleteAccount()).rejects.toThrow('no pudimos eliminar tu cuenta')
    expect(auth.signOut).not.toHaveBeenCalled()
  })

  it('cuenta borrada: cierra la sesión y no falla si ese cierre falla', async () => {
    auth.signOut.mockRejectedValue(new Error('user not found'))
    await expect(deleteAccount()).resolves.toBeUndefined()
    expect(rpc).toHaveBeenCalledWith('delete_my_account')
    expect(auth.signOut).toHaveBeenCalled()
  })
})

describe('salir desde la pantalla de error', () => {
  it('con servidor hace el cierre normal, sin recargar', async () => {
    await forceSignOut()
    expect(device.removeDevicePush).toHaveBeenCalledOnce()
    expect(device.clearSessionData).toHaveBeenCalledOnce()
    expect(log).not.toContain('replace:/')
  })

  it.each([
    ['responde con error', () => auth.signOut.mockResolvedValue({ error: { message: 'Failed to fetch' } })],
    ['lanza', () => auth.signOut.mockRejectedValue(new Error('boom'))],
  ])('si el cierre %s, quita la sesión sin borrar los datos de la cuenta', async (_name, breakSignOut) => {
    breakSignOut()
    await forceSignOut()
    expect([...stored.keys()]).toEqual(['hito-theme'])
    expect(log.at(-1)).toBe('replace:/')
    expect(device.clearSessionData).not.toHaveBeenCalled()
  })

  it('si el cierre no responde, sale igual', async () => {
    vi.useFakeTimers()
    auth.signOut.mockReturnValue(new Promise(() => {}))
    const done = forceSignOut()
    await vi.advanceTimersByTimeAsync(SIGN_OUT_LIMIT_MS)
    await done
    expect(log.at(-1)).toBe('replace:/')
    vi.useRealTimers()
  })
})

describe('limpieza del dispositivo al borrar la cuenta', () => {
  it('cancela los avisos y borra los datos locales solo después de borrar la cuenta', async () => {
    device.removeDevicePush.mockImplementation(async () => void log.push('push'))
    device.clearSessionData.mockImplementation(() => void log.push('clear'))
    await deleteAccount()
    expect(log).toEqual(['remove:avatars', 'remove:goal-covers', 'rpc:delete_my_account', 'push', 'signOut', 'clear'])
  })

  it.each([
    ['fallan las fotos', () => { fail.list = 'avatars' }],
    ['falla el RPC', () => { fail.rpc = true }],
  ])('si %s, conserva los avisos y los borradores', async (_name, breakDeletion) => {
    breakDeletion()
    await expect(deleteAccount()).rejects.toThrow()
    expect(device.removeDevicePush).not.toHaveBeenCalled()
    expect(device.clearSessionData).not.toHaveBeenCalled()
  })

  it.each([
    ['responde con error', () => auth.signOut.mockResolvedValue({ error: { message: 'Failed to fetch' } })],
    ['lanza', () => auth.signOut.mockRejectedValue(new Error('user not found'))],
  ])('limpia aunque el cierre de sesión final %s', async (_name, breakSignOut) => {
    breakSignOut()
    await expect(deleteAccount()).resolves.toBeUndefined()
    expect(device.removeDevicePush).toHaveBeenCalledOnce()
    expect(device.clearSessionData).toHaveBeenCalledOnce()
  })

  it.each([
    ['responde con error', () => auth.signOut.mockResolvedValue({ error: { message: 'Failed to fetch' } })],
    ['lanza', () => auth.signOut.mockRejectedValue(new Error('boom'))],
  ])('si el cierre de sesión %s, quita la sesión guardada y recarga en el acceso', async (_name, breakSignOut) => {
    breakSignOut()
    device.clearSessionData.mockImplementation(() => void log.push('clear'))
    await deleteAccount()
    expect([...stored.keys()]).toEqual(['hito-theme'])
    expect(log.slice(-2)).toEqual(['clear', 'replace:/'])
  })

  it('si la sesión se cierra bien, no recarga: la app ya vuelve sola al acceso', async () => {
    await deleteAccount()
    expect(log).not.toContain('replace:/')
  })
})

describe('entrar', () => {
  it('nunca muestra el error crudo del proveedor', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { message: 'Invalid login credentials' } })
    await expect(signIn('a@example.com', 'x')).rejects.toThrow('Email o contraseña incorrectos.')
    auth.signInWithPassword.mockResolvedValue({ error: { message: 'Database error querying schema' } })
    await expect(signIn('a@example.com', 'x')).rejects.toThrow('Algo salió mal')
  })
})

describe('deleteAccount', () => {
  it('removes only the own photos before deleting the account', async () => {
    await deleteAccount()
    expect(remaining()).toEqual(['u2/avatar.jpg', 'u2/g9-1.webp'])
    expect(log).toEqual(['remove:avatars', 'remove:goal-covers', 'rpc:delete_my_account', 'signOut'])
  })

  it('deletes the account when the cover bucket does not exist on the server', async () => {
    fail.missing = 'goal-covers'
    await deleteAccount()
    expect(log).toEqual(['remove:avatars', 'rpc:delete_my_account', 'signOut'])
  })

  it('removes every page and every subfolder', async () => {
    for (let i = 0; i < 250; i++) files['goal-covers'].add(`u1/g1-${1000 + i}.webp`)
    files['goal-covers'].add('u1/old/deeper/g2-1.jpg')
    await deleteAccount()
    expect(remaining()).toEqual(['u2/avatar.jpg', 'u2/g9-1.webp'])
    expect(deleted()).toBe(true)
  })

  it('deletes an account without photos', async () => {
    uid = 'u3'
    await deleteAccount()
    expect(log).toEqual(['rpc:delete_my_account', 'signOut'])
  })

  it.each([
    ['listing fails', () => { fail.list = 'goal-covers' }],
    ['removing fails', () => { fail.remove = (path) => path.endsWith('.webp') }],
    ['removing leaves files behind without an error', () => { fail.remove = () => true; fail.silent = true }],
  ])('keeps the account when %s, and a retry finishes', async (_name, breakStorage) => {
    breakStorage()
    await expect(deleteAccount()).rejects.toThrow('tu cuenta no se eliminó')
    expect(deleted()).toBe(false)
    expect(log).not.toContain('signOut')

    delete fail.list
    delete fail.remove
    await deleteAccount()
    expect(remaining()).toEqual(['u2/avatar.jpg', 'u2/g9-1.webp'])
    expect(deleted()).toBe(true)
  })

  it('says the photos are gone when only the account deletion fails, and a retry finishes', async () => {
    fail.rpc = true
    await expect(deleteAccount()).rejects.toThrow('Tus fotos ya se borraron, pero no pudimos eliminar tu cuenta')
    expect(log).not.toContain('signOut')

    await expect(deleteAccount()).rejects.toThrow(/^No pudimos eliminar tu cuenta/)

    delete fail.rpc
    await deleteAccount()
    expect(log.at(-1)).toBe('signOut')
  })

  it('does nothing without a session', async () => {
    uid = null
    await expect(deleteAccount()).rejects.toThrow('Tu sesión expiró')
    expect(log).toEqual([])
  })
})
