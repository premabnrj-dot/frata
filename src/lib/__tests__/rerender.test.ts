// rerender() (src/lib/rerender.ts): what a console write's revalidation reaches in Next 15.5. A cached read on a console
// page carries its page's implicit tags; `revalidatePath('/console', 'layout')` (36 calls until 2026-11-30) expired a tag
// none of them carries (the page id names its route group), so it only ever bought the reply's redraw; a plain page path
// expires every cached read on that page. The redraw tag must be carried by none. Pins Next's behaviour: an upgrade that
// changes it fails here first (SP·4, Next 16).
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const tagged: string[] = []
vi.mock('next/cache', () => ({ revalidateTag: (t: string) => { tagged.push(t) } }))

describe('rerender', () => {
  it('revalidates one tag, and no cached console read carries it', async () => {
    const { rerender, RERENDER_TAG } = await import('../rerender')
    rerender()
    expect(tagged).toEqual([RERENDER_TAG])
    const { getImplicitTags } = await import('next/dist/server/lib/implicit-tags')
    // The page ids Next gives these routes (.next/server/app-paths-manifest.json).
    for (const [page, path] of [['/(console)/console/orders/page', '/console/orders'], ['/(console)/console/page', '/console'], ['/(console)/console/orders/[number]/page', '/console/orders/1042']]) {
      const { tags } = await getImplicitTags(page!, new URL(`http://console.test${path}`), null)
      expect(tags).not.toContain(RERENDER_TAG)
      expect(tags).not.toContain('_N_T_/console/layout') // the old call's tag: it matched no page
      expect(tags).toContain('_N_T_/(console)/console/layout')
      expect(tags).toContain(`_N_T_${path}`) // a plain page path would expire this page's cached reads
    }
  })
})
