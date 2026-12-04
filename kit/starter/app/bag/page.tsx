import { shop } from '@/lib/frrata'
import { bagWords } from '@/lib/words'
import { BagPageView } from '@/components/bag-page'

export const metadata = { title: 'Your bag', robots: { index: false, follow: true } }

/** The bag, as a page (the header's bag opens the same view as a drawer). Checkout is the store's own, on Frrata. */
export default async function BagPage() {
  const s = await shop()
  return (
    <div className="wrap bagp">
      <h1 className="sr-only">Your bag</h1>
      {s ? <BagPageView words={bagWords(s)} /> : null}
      <noscript><p className="mut">Your bag needs scripts to show what you added. Turn them on, or message the shop to order.</p></noscript>
    </div>
  )
}
