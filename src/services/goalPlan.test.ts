import { afterEach, describe, expect, it, vi } from 'vitest'
import { requestGoalPlan, requestQuestions } from './goalPlan'

vi.mock('@/services/auth', () => ({ getSession: async () => ({ access_token: 'token-a' }) }))

const input = { title: 'Correr 10K' } as Parameters<typeof requestQuestions>[0]

function answer(status: number, body: string) {
  const fetchMock = vi.fn<typeof fetch>(async () => new Response(body, { status }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())

describe('pedir sugerencias de IA', () => {
  it('manda el token de la sesión', async () => {
    const fetchMock = answer(200, '{"questions":[]}')
    await requestQuestions(input)
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({ Authorization: 'Bearer token-a' })
  })

  it('al agotar la cuota del día lo dice, para que no reintente en vano', async () => {
    answer(429, '{"error":{"code":"daily_limit"}}')
    await expect(requestQuestions(input)).rejects.toThrow('Mañana tendrás más')
  })

  it('una respuesta que no es JSON o sin plan ofrece seguir a mano', async () => {
    answer(502, '<html>Bad gateway</html>')
    await expect(requestGoalPlan(input)).rejects.toThrow('escribe las tuyas')
    answer(200, '{}')
    await expect(requestGoalPlan(input)).rejects.toThrow('escribe las tuyas')
  })

  it('sin red ofrece seguir a mano, sin el error técnico', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))
    await expect(requestQuestions(input)).rejects.toThrow('escribe las tuyas')
  })
})
