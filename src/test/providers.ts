import { createElement, type ReactElement, type ReactNode } from 'react'
import { cleanup, screen } from '@testing-library/react'
import { afterEach } from 'vitest'
import { SessionProvider, type SessionValue } from '@/app/session'
import { ToastProvider } from '@/app/toast'

// Sin `globals` en Vitest, Testing Library no desmonta sola entre tests.
afterEach(cleanup)

const session = { userId: 'user-a', email: 'a@example.com', displayName: 'A' } as SessionValue

export function AppProviders({ children }: { children: ReactNode }): ReactElement {
  return createElement(SessionProvider, { value: session }, createElement(ToastProvider, null, children))
}

/** Texto del aviso visible, o null. */
export const toastText = () => screen.queryByRole('status')?.textContent ?? null
