import { describe, expect, it } from 'vitest'
import { jsonBytes } from '../json-bytes'

// S7a·6: jsonBytes gives today's layerBytes values (the number a stored menu is capped by) on a menu, a Devanagari
// string and a nested object. The figures were measured on layerBytes before the move and are worked out again here
// independently (UTF-8 bytes of the JSON + one per comma or colon, as the database's jsonb text counts). themes/layer
// re-exports it as layerBytes; themes/__tests__/blocks.test.ts pins that name's own cases.
const menu = [{ id: 'a', label: 'Shop', link: '/products', icon: null, children: [] }]
const independent = (v: unknown) => { const j = JSON.stringify(v); return Buffer.byteLength(j, 'utf8') + (j.match(/[,:]/g)?.length ?? 0) }
const cases: [string, unknown, number][] = [
  ['a menu', menu, 81],
  ['a Devanagari string', 'शादी का संग्रह', 40],
  ['a nested object', { a: [1, 2], b: { c: 'x,y:z' } }, 36],
]
describe('jsonBytes', () => {
  it.each(cases)('counts %s', (_n, v, want) => {
    expect(jsonBytes(v)).toBe(want)
    expect(jsonBytes(v)).toBe(independent(v))
  })
})
