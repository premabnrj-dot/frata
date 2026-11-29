// The photo fetcher's guards without the network: a host resolving to a private address never gets a connection, and a
// photo is stored as the shop's ladder of WebP sizes, never wider than it is.
import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const put: { path: string; type: string; bytes: number }[] = []
vi.mock('@/lib/media/brand-files', () => ({ putFile: async (path: string, body: Buffer, type: string) => { put.push({ path, type, bytes: body.length }) } }))
vi.mock('@/lib/env', async (orig) => ({ ...(await orig<typeof import('@/lib/env')>()), BLOB_STORE_ID: 'store_abc123', isBlobConfigured: () => true }))
vi.mock('node:dns', () => ({ lookup: (_h: string, _o: object, cb: (e: Error | null, a: { address: string; family: number }[]) => void) => cb(null, [{ address: '10.0.0.7', family: 4 }]) }))

describe('photo links', () => {
  it('never connects to a private address, whatever the name says', async () => {
    const { fetchPhoto } = await import('../photo-fetch')
    await expect(fetchPhoto('https://cdn.example.com/a.jpg')).rejects.toMatchObject({ name: 'NotPublic' })
  })
  it('stores the ladder of sizes the photo is wide enough for, in the shop\'s products folder', async () => {
    const { storePhoto } = await import('../photo-fetch')
    const bytes = await sharp({ create: { width: 900, height: 1200, channels: 3, background: '#c0a080' } }).jpeg().toBuffer()
    const T = '11111111-1111-1111-1111-111111111111'
    const p = await storePhoto(T, bytes)
    expect(p.widths).toEqual([400, 800])
    expect(p).toMatchObject({ width: 900, height: 1200 })
    expect(p.base).toMatch(new RegExp(`^https://abc123\\.public\\.blob\\.vercel-storage\\.com/tenants/${T}/products/[0-9a-f-]{36}$`))
    expect(put.map((x) => x.type)).toEqual(['image/webp', 'image/webp'])
    expect(put.every((x) => x.path.startsWith(`tenants/${T}/products/`))).toBe(true)
  })
  it('refuses what is not a photo by its decoded bytes, whatever the server called it', async () => {
    const { storePhoto } = await import('../photo-fetch')
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect width="900" height="900"/></svg>')
    await expect(storePhoto('11111111-1111-1111-1111-111111111111', svg)).rejects.toMatchObject({ name: 'NotAPhoto' })
  })
})
