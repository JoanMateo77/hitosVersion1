// @vitest-environment happy-dom
import { createElement } from 'react'
import { act, fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { SessionProvider, type SessionValue } from '@/app/session'
import type { Goal } from '@/lib/types'
import { PinnedGoals } from '@/screens/today/PinnedGoals'
import '@/test/providers'
import { UserAvatar } from './UserAvatar'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/services/goalCovers', () => ({
  coverUrl: async () => 'https://x.example/cover.jpg',
  forgetCoverUrl: () => {},
}))

const avatar = (avatarUrl: string) => {
  const session = { displayName: 'Ana Ruiz', email: 'a@example.com', profile: { avatarUrl } } as SessionValue
  return createElement(SessionProvider, { value: session }, createElement(UserAvatar, { frame: null }))
}

describe('imágenes que no cargan', () => {
  it('el avatar muestra las iniciales, y vuelve a intentar con una foto nueva', () => {
    const view = render(avatar('https://x.example/a.jpg'))
    fireEvent.error(view.container.querySelector('img')!)
    expect(view.container.querySelector('img')).toBeNull()
    expect(view.container.textContent).toBe('AR')

    view.rerender(avatar('https://x.example/b.jpg'))
    expect(view.container.querySelector('img')?.getAttribute('src')).toBe('https://x.example/b.jpg')
  })

  it('una portada rota deja la tarjeta con su color, como sin foto', async () => {
    const goal = { id: 'g1', title: 'Correr', area: 'salud', color: null, why: null, coverOnCard: true, coverPath: 'u/g1.jpg' }
    const view = render(createElement(PinnedGoals, { goals: [goal as Goal], onOpen: () => {} }))
    await act(async () => {})
    const card = view.getByRole('button')
    expect(card.classList.contains('fc-cover')).toBe(true)

    fireEvent.error(card.querySelector('img')!)
    expect(card.querySelector('img')).toBeNull()
    expect(card.classList.contains('fc-cover')).toBe(false)
  })
})
