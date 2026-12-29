// @vitest-environment happy-dom
import { act, fireEvent, renderHook, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppProviders, toastText } from '@/test/providers'
import { OFFLINE } from '@/test/fakeDb'
import { createNote } from '@/services/notes'
import type { Note } from '@/lib/types'
import { useNoteQuickActions } from './useNoteQuickActions'
import { useCardToggle } from './useCardToggle'

const db = await vi.hoisted(async () => (await import('@/test/fakeDb')).createFakeDb())
vi.mock('@/lib/supabase', () => ({ supabase: db.client }))

let shown: Note
const upsert = (note: Note) => {
  shown = note
}

beforeEach(async () => {
  db.reset()
  shown = await createNote('u', { body: '', items: [{ text: 'pan', done: false }] })
})

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve)))

describe('acciones desde la tarjeta sin conexión', () => {
  it('archivar que no se guarda vuelve a mostrar la nota y avisa', async () => {
    const { result } = renderHook(() => useNoteQuickActions(upsert), { wrapper: AppProviders })
    db.fail(OFFLINE)
    act(() => result.current.setArchived(shown, true))
    expect(shown.archivedAt).not.toBeNull()
    await settle()
    expect(shown.archivedAt).toBeNull()
    expect(toastText()).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Deshacer' })).toBeNull()
  })

  it('marcar un elemento que no se guarda se desmarca y avisa', async () => {
    const { result } = renderHook(() => useCardToggle(upsert), { wrapper: AppProviders })
    db.fail(OFFLINE)
    act(() => result.current(shown, 0))
    expect(shown.items?.[0].done).toBe(true)
    await settle()
    expect(shown.items?.[0].done).toBe(false)
    expect(toastText()).toContain('No se pudo guardar la marca')
  })
})

describe('archivar y deshacer', () => {
  it('"Deshacer" recupera la nota también en la base', async () => {
    const { result } = renderHook(() => useNoteQuickActions(upsert), { wrapper: AppProviders })
    act(() => result.current.setArchived(shown, true))
    await settle()
    expect(db.rows('notes')[0].archived_at).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
    await settle()
    expect(db.rows('notes')[0].archived_at).toBeNull()
    expect(shown.archivedAt).toBeNull()
  })
})
