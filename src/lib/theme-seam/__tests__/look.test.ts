import { beforeEach, describe, expect, it, vi } from 'vitest'
import { displayFamily } from '@/components/shop-preview/fonts'
import { CATALOGUE } from '@/domains/themes/catalogue'
import { resolveStored, schemeVars } from '@/domains/themes/resolve'
import { codeSource } from '@/domains/themes/source'

// S7a·14: the seam's look reads return what the pages computed inline before: Settings' { vars, display } and Content's
// { tabsOn, splitHeader }, for Classic (no stored look) and for a Signal look. previewLook is a stub that counts.
const stub = vi.hoisted(() => ({ look: null as unknown, calls: 0 }))
vi.mock('@/lib/queries/shop-look', () => ({ previewLook: async () => { stub.calls++; return stub.look } }))
vi.mock('@/lib/queries/look', () => ({ extrasOffered: async () => ({ stories: false, pairs: false }) }))

const SHOP = { accent: 'oxide', displayFont: 'fraunces' }
const signal = Object.values(CATALOGUE.signal!).at(-1)!
const SIGNAL = { revisionId: 'r1', themeKey: signal.key, themeVersion: signal.version, styleKey: signal.styles[0]!.key, settings: { settings: { bottomTabs: true, header: 'split', pairing: 'playfair' } } }

describe('the seam look reads', () => {
  beforeEach(() => { stub.calls = 0; stub.look = null })

  it('Classic: no stored look, the inline answers', async () => {
    const { lookReadFor, settingsLookOf, menuOptionsOf } = await import('../look')
    const read = await lookReadFor('t1', true)
    const theme = resolveStored(null, SHOP, codeSource)
    expect(settingsLookOf(read, SHOP)).toEqual({ vars: schemeVars(theme, 'paper'), display: displayFamily(theme.settings.pairing) })
    expect(menuOptionsOf(read, SHOP)).toEqual({ tabsOn: theme.settings.bottomTabs, splitHeader: theme.settings.header === 'split' })
  })
  it('a Signal look: the inline answers', async () => {
    stub.look = SIGNAL
    const { lookReadFor, settingsLookOf, menuOptionsOf } = await import('../look')
    const read = await lookReadFor('t1', true)
    const theme = resolveStored(SIGNAL, SHOP, codeSource)
    expect(theme.settings.bottomTabs).toBe(true)
    expect(theme.settings.header).toBe('split')
    expect(settingsLookOf(read, SHOP)).toEqual({ vars: schemeVars(theme, 'paper'), display: displayFamily(theme.settings.pairing) })
    expect(menuOptionsOf(read, SHOP)).toEqual({ tabsOn: true, splitHeader: true })
  })
  it('not wanted: the look is not read and the answers are Classic\'s', async () => {
    stub.look = SIGNAL
    const { lookReadFor, settingsLookOf, LOOK_READ_FALLBACK } = await import('../look')
    const read = await lookReadFor('t1', false)
    expect(stub.calls).toBe(0)
    expect(settingsLookOf(read, SHOP)).toEqual(settingsLookOf(LOOK_READ_FALLBACK, SHOP))
  })
  it('the fallback is Classic over the code\'s manifests', async () => {
    const { LOOK_READ_FALLBACK, settingsLookOf, menuOptionsOf } = await import('../look')
    const theme = resolveStored(null, SHOP, codeSource)
    expect(settingsLookOf(LOOK_READ_FALLBACK, SHOP).vars).toEqual(schemeVars(theme, 'paper'))
    expect(menuOptionsOf(LOOK_READ_FALLBACK, SHOP).splitHeader).toBe(theme.settings.header === 'split')
  })
})
