import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CATALOGUE } from '@/domains/themes/catalogue'
import { resolveStored } from '@/domains/themes/resolve'
import { codeSource } from '@/domains/themes/source'

// S7a·15: the seam's colours give what the email, document and share-card code worked out inline before, for a Classic
// store (no stored look) and a Signal one. The int tests mock the seam, so this is the only test of how the accent is
// worked out. shopLook and manifestsFor are stubs.
const stub = vi.hoisted(() => ({ look: null as unknown, fail: false }))
vi.mock('@/lib/queries/shop-look', () => ({ shopLook: async () => { if (stub.fail) throw new Error('down'); return stub.look } }))
vi.mock('@/lib/themes/manifests', async () => ({ manifestsFor: async () => (await import('@/domains/themes/source')).codeSource }))

const SHOP = { id: 'shop-1', accent: 'oxide', displayFont: 'fraunces' }
const signal = Object.values(CATALOGUE.signal!).at(-1)!
const SIGNAL = { revisionId: 'r1', themeKey: signal.key, themeVersion: signal.version, styleKey: signal.styles[0]!.key, settings: { settings: { pairing: 'playfair' } } }

describe('the seam colours', () => {
  beforeEach(() => { stub.look = null; stub.fail = false })

  it('Classic: the email accent is the paper scheme\'s accent', async () => {
    const { emailLookAccent } = await import('../colours')
    const theme = resolveStored(null, SHOP, codeSource)
    expect(await emailLookAccent('t1', SHOP as never)).toBe(theme.schemes.paper.accent)
  })
  it('a Signal look: the email accent is the paper scheme\'s accent', async () => {
    stub.look = SIGNAL
    const { emailLookAccent } = await import('../colours')
    const theme = resolveStored(SIGNAL, SHOP, codeSource)
    expect(await emailLookAccent('t1', SHOP as never)).toBe(theme.schemes.paper.accent)
  })
  it('a look that cannot be read: Classic\'s accent, never a failure', async () => {
    stub.fail = true
    const { emailLookAccent } = await import('../colours')
    expect(await emailLookAccent('t1', SHOP as never)).toBe(resolveStored(null, SHOP, codeSource).schemes.paper.accent)
  })
  it('shopLookColours: the paper accent and the tint\'s bg, text and sub, for Classic and for Signal', async () => {
    const { shopLookColours } = await import('../colours')
    for (const look of [null, SIGNAL]) {
      stub.look = look
      const t = resolveStored(look as never, SHOP, codeSource)
      expect(await shopLookColours(SHOP as never)).toEqual({ accent: t.schemes.paper.accent, tint: { bg: t.schemes.tint.bg, text: t.schemes.tint.text, sub: t.schemes.tint.sub } })
    }
  })
})
