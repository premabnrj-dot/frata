import { describe, expect, it } from 'vitest'
import { isChip, paysWords, phoneText, readSearch } from '../list'

describe('a typed customer search', () => {
  it('reads a phone with +91, 0, spaces and dashes; ten digits is exact', () => {
    expect(readSearch('+91 98451 22710')).toEqual({ kind: 'phone', digits: '9845122710', exact: true })
    expect(readSearch('09845122710')).toEqual({ kind: 'phone', digits: '9845122710', exact: true })
    expect(readSearch('98451')).toEqual({ kind: 'phone', digits: '98451', exact: false })
    expect(readSearch('984')).toEqual({ kind: 'none' })
  })
  it('reads a name, spaces collapsed; too short or empty is no search', () => {
    expect(readSearch('  Meera   Iyer ')).toEqual({ kind: 'name', text: 'Meera Iyer' })
    expect(readSearch('m')).toEqual({ kind: 'none' })
    expect(readSearch('')).toEqual({ kind: 'none' })
    expect(readSearch('x'.repeat(200))).toMatchObject({ kind: 'name' })
    expect((readSearch('x'.repeat(200)) as { text: string }).text.length).toBeLessThanOrEqual(60)
  })
})

describe('words', () => {
  it('shows a phone in two groups', () => expect(phoneText('9845122710')).toBe('98451 22710'))
  it('says how a customer pays', () => {
    expect(paysWords(4, 0)).toBe('On delivery, every order')
    expect(paysWords(1, 0)).toBe('On delivery')
    expect(paysWords(0, 2)).toBe('Online, every order')
    expect(paysWords(2, 1)).toBe('On delivery 2, online 1')
    expect(paysWords(0, 0)).toBe('—')
  })
  it('knows its chips', () => { expect(isChip('repeat')).toBe(true); expect(isChip('vip')).toBe(false) })
})
