const EXPECTED_KEY = 'logralo.sign-in-started'
const EXPECTED_FOR_MS = 10 * 60_000

/** Se llama justo antes de salir hacia Google: la vuelta con sesión la pidió esta pestaña. */
export function expectSignIn(now = Date.now()): void {
  try {
    sessionStorage.setItem(EXPECTED_KEY, String(now))
  } catch {
    /* sin almacenamiento solo se pregunta una vez de más */
  }
}

function takeExpected(now: number): boolean {
  try {
    const started = Number(sessionStorage.getItem(EXPECTED_KEY) ?? NaN)
    sessionStorage.removeItem(EXPECTED_KEY)
    return now - started < EXPECTED_FOR_MS
  } catch {
    return false
  }
}

/**
 * ¿La sesión viene en un enlace que esta pestaña no pidió? Cualquiera puede armar uno con SU
 * sesión: quien lo abra escribiría en la cuenta de otra persona creyendo que es la suya.
 */
export function arrivedByLink(hash: string, now = Date.now()): boolean {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  if (!params.has('access_token')) return false
  return !takeExpected(now) || params.has('type')
}

const UNCONFIRMED_KEY = 'logralo.account-to-confirm'

/** En localStorage: recargar o abrir otra pestaña no se salta la pregunta. */
export function setAccountToConfirm(pending: boolean): void {
  try {
    if (pending) localStorage.setItem(UNCONFIRMED_KEY, '1')
    else localStorage.removeItem(UNCONFIRMED_KEY)
  } catch {
    /* sin almacenamiento la sesión tampoco sobrevive a la recarga */
  }
}

export function isAccountToConfirm(): boolean {
  try {
    return localStorage.getItem(UNCONFIRMED_KEY) === '1'
  } catch {
    return false
  }
}
