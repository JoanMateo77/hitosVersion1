import { expect, it } from 'vitest'
import { areaGuide } from './planningMethod'

it.each(['constructor', 'toString', '__proto__', 'inventada'])('el área %s usa la guía general', (area) => {
  expect(areaGuide(area)).toBe(areaGuide('otra'))
})
