import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

const config = JSON.parse(read('vercel.json')) as {
  headers: { source: string; headers: { key: string; value: string }[] }[]
}

// El patrón de `source` de Vercel que usa este proyecto es compatible con RegExp.
function headersFor(path: string): Record<string, string> {
  return Object.fromEntries(
    config.headers
      .filter((rule) => new RegExp(`^${rule.source}$`).test(path))
      .flatMap((rule) => rule.headers.map((h) => [h.key, h.value])),
  )
}

describe('encabezados de vercel.json', () => {
  it('protege todas las rutas y aplica frame-ancestors de verdad', () => {
    for (const path of ['/', '/privacidad', '/sw.js', '/e/x/encuesta.html']) {
      expect(headersFor(path)).toMatchObject({
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Content-Security-Policy': "frame-ancestors 'none'",
      })
    }
  })

  it('conserva los encabezados de caché y de indexación', () => {
    expect(headersFor('/sw.js')['Cache-Control']).toBe('public, max-age=0, must-revalidate')
    expect(headersFor('/e/x/encuesta.html')['X-Robots-Tag']).toBe('noindex, nofollow')
  })

  // Las páginas de /e/ traen scripts y estilos en línea que la política de la app no admite.
  it('no aplica la política de la app a las páginas sueltas de /e/', () => {
    expect(headersFor('/')['Content-Security-Policy-Report-Only']).toBeDefined()
    expect(headersFor('/e/x/encuesta.html')['Content-Security-Policy-Report-Only']).toBeUndefined()
  })

  it('autoriza por hash cada script en línea de index.html', () => {
    const scripts = [...read('index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)]
    expect(scripts.length).toBeGreaterThan(0)
    for (const [, body] of scripts) {
      const hash = createHash('sha256').update(body).digest('base64')
      expect(headersFor('/')['Content-Security-Policy-Report-Only']).toContain(`'sha256-${hash}'`)
    }
  })
})
