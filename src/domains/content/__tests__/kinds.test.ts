import { describe, expect, it } from 'vitest'
import { ICON_NAMES } from '../../icons/names'
import { menuForSave, readMenu } from '../kinds'
import { MENU_LIMITS } from '../menus-facts'

// S7a·5: the menus moved to content/menus(-facts); a menu's link is still shopPath — a link inside the shop, never an
// outside address — on the way in (menuForSave) and at render time (readMenu), and the caps hold.
const item = (id: string, over: Record<string, unknown> = {}) => ({ id, label: id, link: '/products', icon: null, children: [], ...over })
const BAD = ['javascript:alert(1)', '//evil.example', 'https://evil.example/x']

describe('a menu link is a path inside the shop', () => {
  it.each(BAD)('menuForSave refuses %s', (link) => {
    expect(menuForSave('main', [item('a', { link })]).ok).toBe(false)
    expect(menuForSave('main', [item('a', { children: [item('b', { link })] })]).ok).toBe(false)
  })
  it.each(BAD)('readMenu (render time) refuses %s', (link) => {
    expect(readMenu('main', [item('a', { link })])).toBeNull()
    expect(readMenu('footer', [item('a', { link })])).toBeNull()
  })
  it('accepts a collection path', () => {
    expect(menuForSave('main', [item('a', { link: '/collections/sarees' })]).ok).toBe(true)
    expect(readMenu('main', [item('a', { link: '/collections/sarees' })])).toHaveLength(1)
  })
})

describe('the menu caps', () => {
  it('are 40 (label), 12 (items), 5 (tabs) and 3 (depth)', () => {
    expect(MENU_LIMITS).toEqual({ depth: 3, items: 12, tabs: 5, label: 40 })
  })
  it('a label of 41 characters, 13 top items, 6 tabs and 4 levels are refused; the caps themselves pass', () => {
    expect(menuForSave('main', [item('a', { label: 'x'.repeat(40) })]).ok).toBe(true)
    expect(menuForSave('main', [item('a', { label: 'x'.repeat(41) })]).ok).toBe(false)
    expect(menuForSave('main', Array.from({ length: 12 }, (_, i) => item(`p${i}`))).ok).toBe(true)
    expect(menuForSave('main', Array.from({ length: 13 }, (_, i) => item(`p${i}`))).ok).toBe(false)
    const tab = (i: number) => item(`t${i}`, { icon: ICON_NAMES[0] })
    expect(menuForSave('tabs', Array.from({ length: 5 }, (_, i) => tab(i))).ok).toBe(true)
    expect(menuForSave('tabs', Array.from({ length: 6 }, (_, i) => tab(i))).ok).toBe(false)
    expect(menuForSave('main', [item('a', { children: [item('b', { children: [item('c')] })] })]).ok).toBe(true)
    expect(menuForSave('main', [item('a', { children: [item('b', { children: [item('c', { children: [item('d')] })] })] })]).ok).toBe(false)
  })
  it('the stored read holds the same depth and item caps', () => {
    expect(readMenu('main', Array.from({ length: 13 }, (_, i) => item(`p${i}`)))).toBeNull()
    expect(readMenu('main', [item('a', { children: [item('b', { children: [item('c', { children: [item('d')] })] })] })])).toBeNull()
  })
})
