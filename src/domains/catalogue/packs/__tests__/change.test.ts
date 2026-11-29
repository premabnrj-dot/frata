import { describe, expect, it } from 'vitest'
import { packChange } from '..'

// What a store's change of "what you sell" means (plan docs/plans/2026-11-23-c1-category-packs.md, C1b·1): the packs it
// adds and drops, and the starting HSN, moved only while the merchant never changed it.
describe('packChange', () => {
  it('adding ethnic to a women store moves the untouched starting HSN 6204 → 6211', () => {
    expect(packChange(['women'], ['women', 'ethnic'], '6204')).toEqual({ added: ['ethnic'], removed: [], hsn: '6211' })
  })
  it('never replaces a merchant’s own HSN', () => {
    expect(packChange(['women'], ['women', 'ethnic'], '6109')).toEqual({ added: ['ethnic'], removed: [], hsn: null })
  })
  it('a store that never said ([], treated as clothing) going to beauty moves 6211 → 3304', () => {
    expect(packChange([], ['beauty'], '6211')).toEqual({ added: ['beauty'], removed: [], hsn: '3304' })
  })
  it('ignores unknown keys', () => {
    expect(packChange(['women', 'toys'], ['women', 'gadgets'], '6204')).toEqual({ added: [], removed: [], hsn: null })
  })
  it('no change is nothing', () => {
    expect(packChange(['women', 'ethnic'], ['ethnic', 'women'], '6211')).toEqual({ added: [], removed: [], hsn: null })
  })
  it('lists what was dropped, in registry order', () => {
    expect(packChange(['beauty', 'women', 'men'], ['men'], '6204')).toEqual({ added: [], removed: ['women', 'beauty'], hsn: '6203' })
  })
})
