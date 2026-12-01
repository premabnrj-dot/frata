// Analytics lists sources and campaigns most orders first, ties by name (localeCompare): the grouped read comes back in
// no order (a hash grouping, speed plan 3·3), so the name alone decides a tie, the same on every load.
import { describe, expect, it } from 'vitest'
import { byOrdersThen } from '@/lib/queries/analytics'

describe('byOrdersThen', () => {
  it('most orders first, then by name whatever order the rows came in', () => {
    const rows = (names: [string, number][]) => names.map(([name, orders]) => ({ name, cur: { orders } }))
    const want = ['diwali', 'Bio', 'reel', 'story', 'Zari']
    for (const input of [rows([['story', 3], ['Zari', 3], ['diwali', 9], ['reel', 3], ['Bio', 3]]), rows([['Bio', 3], ['reel', 3], ['Zari', 3], ['story', 3], ['diwali', 9]])]) {
      expect(input.sort(byOrdersThen((c) => c.name)).map((c) => c.name)).toEqual(want)
    }
  })
})
