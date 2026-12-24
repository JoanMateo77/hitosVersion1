import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionCache } from '@/lib/sessionCache'
import { deleteAccount, signIn, signOut } from './auth'

const auth = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
}))
const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ supabase: { auth, rpc } }))

beforeEach(() => {
  vi.resetAllMocks()
  auth.signOut.mockResolvedValue({ error: null })
  rpc.mockResolvedValue({ error: null })
  sessionCache.set('goals:user-a', ['meta privada'])
})

describe('cerrar sesión y borrar la cuenta', () => {
  it('cerrar sesión vacía los datos en memoria aunque el servidor falle', async () => {
    auth.signOut.mockResolvedValue({ error: { message: 'Failed to fetch' } })
    await expect(signOut()).rejects.toThrow()
    expect(sessionCache.has('goals:user-a')).toBe(false)
  })

  it('si el borrado de la cuenta falla, no cierra la sesión como si se hubiera borrado', async () => {
    rpc.mockResolvedValue({ error: { message: 'Failed to fetch' } })
    await expect(deleteAccount()).rejects.toThrow('conexión')
    expect(auth.signOut).not.toHaveBeenCalled()
  })

  it('cuenta borrada: cierra la sesión y no falla si ese cierre falla', async () => {
    auth.signOut.mockRejectedValue(new Error('user not found'))
    await expect(deleteAccount()).resolves.toBeUndefined()
    expect(rpc).toHaveBeenCalledWith('delete_my_account')
    expect(auth.signOut).toHaveBeenCalled()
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
