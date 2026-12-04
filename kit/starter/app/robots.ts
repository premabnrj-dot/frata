import type { MetadataRoute } from 'next'

// A site is indexed only on its production deployment. Any other (a preview, a branch, your computer) tells search engines
// to keep out: robots.txt here, and the same words as a `noindex` meta on every page (app/layout.tsx). Read per request, so
// a promoted deployment is never stuck with the answer it was built with.
export const dynamic = 'force-dynamic'

export default function robots(): MetadataRoute.Robots {
  return process.env.VERCEL_ENV === 'production'
    ? { rules: { userAgent: '*', allow: '/', disallow: ['/bag', '/search'] } }
    : { rules: { userAgent: '*', disallow: '/' } }
}
