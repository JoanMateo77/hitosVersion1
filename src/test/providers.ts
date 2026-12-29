import { createElement, type ReactElement, type ReactNode } from 'react'
import { cleanup, screen } from '@testing-library/react'
import { afterEach } from 'vitest'
import { SessionProvider, type SessionValue } from '@/app/session'
import { ToastProvider } from '@/app/toast'
import { claimNoteSaves } from '@/lib/noteSaves'

// Sin `globals` en Vitest, Testing Library no desmonta sola entre tests.
afterEach(cleanup)
// Un envío retenido por un test no puede dejar ocupada la fila de esa nota en el siguiente.
afterEach(() => {
  claimNoteSaves('next-test')
  claimNoteSaves(null)
})

const session = { userId: 'user-a', email: 'a@example.com', displayName: 'A' } as SessionValue

export function AppProviders({ children }: { children: ReactNode }): ReactElement {
  return createElement(SessionProvider, { value: session }, createElement(ToastProvider, null, children))
}

/** Texto del aviso visible, o null. */
export const toastText = () => screen.queryByRole('status')?.textContent ?? null
