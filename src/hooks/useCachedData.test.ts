// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import '@/test/providers'
import { sessionCache } from '@/lib/sessionCache'
import { useCachedData } from './useCachedData'

const offline = () => Promise.reject(new Error('Failed to fetch'))

function load(loader: () => Promise<string>, key = 'k') {
  return renderHook((props) => useCachedData(props.key, props.loader, [props.loader]), {
    initialProps: { key, loader },
  })
}

beforeEach(() => sessionCache.clear())

describe('useCachedData', () => {
  it('con datos ya vistos, un fallo al revalidar no los borra ni muestra error', async () => {
    sessionCache.set('k', 'lo de antes')
    const { result } = load(offline)
    expect(result.current).toMatchObject({ data: 'lo de antes', loading: false })
    await waitFor(() => expect(result.current.refreshing).toBe(false))
    expect(result.current).toMatchObject({ data: 'lo de antes', error: null })
  })

  it('sin datos previos muestra el error y "reintentar" los trae', async () => {
    let online = false
    const loader = () => (online ? Promise.resolve('datos') : offline())
    const { result } = load(loader)
    await waitFor(() => expect(result.current.error).toContain('conexión'))
    online = true
    act(() => result.current.reload())
    await waitFor(() => expect(result.current).toMatchObject({ data: 'datos', error: null }))
  })

  it('al cambiar de clave no muestra lo anterior ni lo pisa una respuesta tardía', async () => {
    let resolveOld: (value: string) => void = () => {}
    sessionCache.set('a', 'meta A')
    const { result, rerender } = load(() => new Promise<string>((resolve) => (resolveOld = resolve)), 'a')
    expect(result.current.data).toBe('meta A')
    rerender({ key: 'b', loader: () => new Promise<string>(() => {}) })
    expect(result.current).toMatchObject({ data: null, loading: true })
    await act(async () => resolveOld('meta A tarde'))
    expect(result.current.data).toBeNull()
    expect(sessionCache.has('b')).toBe(false)
  })

  it('una edición local se conserva al volver a la pantalla', async () => {
    const loader = () => Promise.resolve('original')
    const first = load(loader)
    await waitFor(() => expect(first.result.current.data).toBe('original'))
    act(() => first.result.current.mutate(() => 'editado'))
    first.unmount()
    expect(load(loader).result.current.data).toBe('editado')
  })
})
