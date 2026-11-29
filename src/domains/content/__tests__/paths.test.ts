import { describe, expect, it } from 'vitest'
import { SHOP_PATH } from '../paths'
import { shopPath } from '../path-schema'

// SHOP_PATH's one home (S7a·2, ruling 1): content, designs, the API and S5a's policy view import it here.
const refused = ['javascript:alert(1)', '//evil.example', 'https://evil.example/x', '/products/Kurta', '/admin', '']
const accepted = ['/', '/products', '/products/kurta', '/collections/festive-edit', '/policies/returns', '/pages/about']

describe('SHOP_PATH and shopPath', () => {
  it('refuse anything that leaves the shop', () => {
    for (const s of refused) {
      expect(SHOP_PATH.test(s), s).toBe(false)
      expect(shopPath.safeParse(s).success, s).toBe(false)
    }
  })
  it('accept the shop’s own paths', () => {
    for (const s of accepted) {
      expect(SHOP_PATH.test(s), s).toBe(true)
      expect(shopPath.safeParse(s).success, s).toBe(true)
    }
  })
})
