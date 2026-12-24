import { createElement, type ReactNode } from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import App from '@/App'
import { ThemeProvider } from '@/app/ThemeProvider'
import { PRIVACY, TERMS } from '@/content/legal'
import { Auth } from '@/screens/Auth'

const supabaseState = vi.hoisted(() => ({ configured: true }))

vi.mock('@/lib/supabase', () => ({
  get isSupabaseConfigured() {
    return supabaseState.configured
  },
  supabase: {},
}))

// ThemeProvider lee el tema guardado y aquí no hay DOM: readTheme cae al valor por defecto.
async function render(path: string, node: ReactNode): Promise<string> {
  const tree = createElement(ThemeProvider, null, createElement(StaticRouter, { location: path }, node))
  const stream = await renderToReadableStream(tree)
  await stream.allReady
  return new Response(stream).text()
}

describe('rutas públicas', () => {
  it.each([PRIVACY, TERMS])('muestra $path sin sesión', async (doc) => {
    const html = await render(doc.path, createElement(App))
    expect(html).toContain(doc.title)
    expect(html).not.toContain('type="password"')
  })

  it('muestra la política aunque falte configurar Supabase', async () => {
    supabaseState.configured = false
    const html = await render(PRIVACY.path, createElement(App))
    supabaseState.configured = true
    expect(html).toContain(PRIVACY.title)
  })

  it('enlaza privacidad y términos desde el acceso', async () => {
    const html = await render('/', createElement(Auth))
    expect(html).toContain(`href="${PRIVACY.path}"`)
    expect(html).toContain(`href="${TERMS.path}"`)
  })
})
