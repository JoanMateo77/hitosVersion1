// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import { arrivedByLink, expectSignIn } from './linkedAccount'

beforeEach(() => sessionStorage.clear())

describe('entrar por un enlace', () => {
  it('un enlace con sesión pide confirmar la cuenta', () => {
    expect(arrivedByLink('#access_token=x&refresh_token=y&type=signup')).toBe(true)
    expect(arrivedByLink('#access_token=x&refresh_token=y')).toBe(true)
  })

  it('volver de Google en la misma pestaña no pregunta, y solo vale una vez', () => {
    expectSignIn()
    expect(arrivedByLink('#access_token=x')).toBe(false)
    expect(arrivedByLink('#access_token=x')).toBe(true)
  })

  it('abrir la app sin enlace no pregunta', () => {
    expect(arrivedByLink('')).toBe(false)
    expect(arrivedByLink('#seccion')).toBe(false)
  })

  it('un intento de Google abandonado hace rato no autoriza un enlace posterior', () => {
    expectSignIn(0)
    expect(arrivedByLink('#access_token=x', 11 * 60_000)).toBe(true)
  })

  it('un enlace de recuperación pregunta aunque se haya empezado a entrar con Google', () => {
    expectSignIn()
    expect(arrivedByLink('#access_token=x&type=recovery')).toBe(true)
  })
})
