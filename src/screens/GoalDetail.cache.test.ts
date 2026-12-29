import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { SessionProvider, type SessionValue } from '@/app/session'
import { ToastProvider } from '@/app/toast'
import { sessionCache } from '@/lib/sessionCache'
import { GoalDetail } from './GoalDetail'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

// Sin efectos: renderToString pinta solo lo que la pantalla lee en su primer render.
function firstPaint(userId: string): string {
  const session = { userId, profile: {} } as SessionValue
  const screen = createElement(Route, { path: '/meta/:goalId', element: createElement(GoalDetail) })
  const router = createElement(MemoryRouter, { initialEntries: ['/meta/g1'] }, createElement(Routes, null, screen))
  return renderToString(createElement(SessionProvider, { value: session }, createElement(ToastProvider, null, router)))
}

describe('detalle de meta y caché en memoria', () => {
  it('no pinta la copia que dejó otra cuenta con la misma dirección de meta', () => {
    const goal = {
      id: 'g1', title: 'Meta privada de A', status: 'active', area: 'otra', templateKey: 'personalizada',
      color: null, coverPath: null, why: null, targetDate: null, createdAt: '2026-01-01T00:00:00Z',
    }
    const snapshot = {
      goal, milestones: [], blocks: [], weekSessions: [], advances: [], stats: { done: 0, minutes: 0 },
      weekMinutes: 0, habits: [], habitChecks: [],
    }
    sessionCache.set('goal:g1', snapshot)
    sessionCache.set('goal:user-a:g1', snapshot)

    expect(firstPaint('user-b')).not.toContain('Meta privada de A')
  })
})
