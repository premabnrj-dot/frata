import { describe, expect, it } from 'vitest'
import { cleanPhotoUrl, isPublicAddress, photoUrlsOf } from '../photo-urls'

describe('photo links from an export', () => {
  it('keeps https links to a host name, once each, ten at most', () => {
    expect(photoUrlsOf(['https://cdn.shopify.com/s/files/a.jpg', 'https://cdn.shopify.com/s/files/a.jpg', 'https://shop.example.in/wp-content/b.png, https://shop.example.in/c.webp'])).toEqual([
      'https://cdn.shopify.com/s/files/a.jpg', 'https://shop.example.in/wp-content/b.png', 'https://shop.example.in/c.webp'])
    expect(photoUrlsOf(Array.from({ length: 20 }, (_, i) => `https://cdn.example.com/${i}.jpg`))).toHaveLength(10)
  })
  it('refuses http, numbers for a host, localhost, credentials and odd ports', () => {
    for (const u of ['http://cdn.example.com/a.jpg', 'https://127.0.0.1/a.jpg', 'https://10.0.0.5/a.jpg', 'https://[::1]/a.jpg', 'https://localhost/a.jpg', 'https://a:b@cdn.example.com/x.jpg', 'https://cdn.example.com:8443/x.jpg', 'https://intranet/x.jpg', 'https://db.internal/x.jpg'])
      expect(cleanPhotoUrl(u)).toBeNull()
  })
})

describe('where a fetch may go', () => {
  it('only public addresses', () => {
    for (const ip of ['10.1.2.3', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.1.1', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:127.0.0.1', '198.18.0.1', '::7f00:1', '::ffff:7f00:1', '2002:7f00:1::1', '2002:a00:1::', '2001:0:4136:e378::1', '64:ff9b::a00:1', '203.0.113.5', '192.0.2.1'])
      expect(isPublicAddress(ip)).toBe(false)
    for (const ip of ['23.227.38.65', '151.101.1.140', '2a04:4e42::1', '8.8.8.8', '::ffff:23.227.38.65', '2002:17e3:2641::1']) expect(isPublicAddress(ip)).toBe(true)
  })
})
