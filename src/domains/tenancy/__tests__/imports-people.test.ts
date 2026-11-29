import { describe, expect, it } from 'vitest'
import { importsPeople } from '../roles'

describe('who imports customers and past orders (owner, 2026-11-29)', () => {
  it('owner and Manager always; a partner only before handover; never staff, an accountant or a support visit', () => {
    expect(importsPeople('owner', true, false)).toBe(true)
    expect(importsPeople('admin', true, false)).toBe(true)
    expect(importsPeople('partner', false, false)).toBe(true)
    expect(importsPeople('partner', true, false)).toBe(false)
    expect(importsPeople('staff', false, false)).toBe(false)
    expect(importsPeople('accountant', false, false)).toBe(false)
    expect(importsPeople('owner', true, true)).toBe(false)
  })
})
