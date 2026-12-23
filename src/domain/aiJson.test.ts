import { describe, expect, it } from 'vitest'
import { cleanText, isRecord, readTime } from '@/domain/aiJson'

describe('aiJson', () => {
  it('isRecord solo acepta objetos', () => {
    expect([{}, [], null, 'x', undefined].map(isRecord)).toEqual([true, false, false, false, false])
  })
  it('cleanText junta espacios, recorta y descarta lo que no es texto', () => {
    expect(cleanText('  a \n b  ')).toBe('a b')
    expect(cleanText('abcdef', 3)).toBe('abc')
    expect(cleanText(7)).toBe('')
  })
  it('readTime solo acepta HH:MM', () => {
    expect(['08:30', '24:00', '8:30', 830].map(readTime)).toEqual(['08:30', null, null, null])
  })
})
