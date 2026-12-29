import { afterEach, describe, expect, it, vi } from 'vitest'
import { FALLBACK_LIMIT, createPlanMetaHandler } from './planMetaApp'

const env = { VITE_SUPABASE_URL: 'https://db.example', VITE_SUPABASE_ANON_KEY: 'anon', GEMINI_API_KEY: 'k' }
const CHARGE = '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b'

/** Auth válido, cuota en la base y todos los modelos de IA caídos. Devuelve lo que se pidió a la base. */
function fakeNetwork() {
  const rpc: { name: string; body: unknown }[] = []
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: 'user-a' })
    const name = url.split('/rest/v1/rpc/')[1]
    if (name) {
      rpc.push({ name, body: JSON.parse(String(init?.body)) })
      return Response.json(name === 'ai_quota_take' ? CHARGE : null)
    }
    return new Response('down', { status: 503 })
  })
  return rpc
}

const ask = (handler: (request: Request) => Promise<Response>) =>
  handler(
    new Request('http://localhost/api/plan-meta', {
      method: 'POST',
      headers: { Authorization: 'Bearer token-a' },
      body: JSON.stringify({ title: 'Correr 10K', action: 'questions' }),
    }),
  )

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('cuota de IA con las dependencias reales', () => {
  it.each([
    [undefined, 100],
    ['5', 5],
    ['abc', 100],
    ['-1', 100],
  ])('AI_DAILY_LIMIT=%s cobra con límite %i y devuelve el uso si la IA cae', async (value, limit) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const rpc = fakeNetwork()
    const res = await ask(createPlanMetaHandler({ ...env, AI_DAILY_LIMIT: value }))
    expect(res.status).toBe(502)
    expect(rpc).toEqual([
      { name: 'ai_quota_take', body: { p_limit: limit } },
      { name: 'ai_quota_refund', body: { p_charge: CHARGE } },
    ])
  })

  it('con la base caída el respaldo por instancia es mucho más corto que el límite diario', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', async (input: string) => {
      if (input.endsWith('/auth/v1/user')) return Response.json({ id: 'user-a' })
      if (input.includes('/rpc/')) return new Response('down', { status: 500 })
      return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"questions":[]}' }] } }] })
    })
    const handler = createPlanMetaHandler(env)
    const statuses: number[] = []
    for (let i = 0; i < FALLBACK_LIMIT + 1; i++) statuses.push((await ask(handler)).status)
    expect(statuses.filter((s) => s === 429)).toHaveLength(1)
  })
})
