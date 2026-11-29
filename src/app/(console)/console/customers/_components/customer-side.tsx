import Link from 'next/link'
import { Money } from '@/components/data/numeric'
import { RecordFrame } from '@/components/data/record-frame'
import { Badge } from '@/components/ui/badge'
import { button } from '@/components/ui/button'
import { paysWords, phoneText } from '@/domains/customers/list'
import { paise } from '@/domains/money/paise'
import type { CustomerView } from '@/lib/queries/customers-list'
import { STATE } from '../../orders/_components/labels'
import { dayWords } from './when'

// =============================================================================
// FILE: src/app/(console)/console/customers/_components/customer-side.tsx — ONE CUSTOMER BESIDE THE LIST (mockup § Quick look):
// call and WhatsApp, three figures, first order, how they pay, order updates, EkCode, their orders. Read only.
// =============================================================================

export function CustomerSide({ c, now, closeHref, prevHref, nextHref, prefix }: { c: CustomerView; now: Date; closeHref: string; prevHref?: string; nextHref?: string; prefix: string }) {
  return (
    <RecordFrame title={c.name} closeHref={closeHref} {...(prevHref ? { prevHref } : {})} {...(nextHref ? { nextHref } : {})}>
      <div className="flex flex-col gap-2">
        <p className="font-num text-sm">{phoneText(c.phone)}</p>
        <div className="flex flex-wrap gap-2">
          <a href={`tel:+91${c.phone}`} className={button({ variant: 'secondary', size: 'sm' })}>Call</a>
          <a href={`https://wa.me/91${c.phone}`} target="_blank" rel="noreferrer" aria-label="WhatsApp (opens in a new tab)" className={button({ variant: 'secondary', size: 'sm' })}>WhatsApp</a>
        </div>
      </div>
      <dl className="grid grid-cols-3 overflow-hidden rounded-lg border border-line-soft">
        <div className="flex flex-col-reverse gap-0.5 p-3"><dt className="text-small text-muted-foreground">Orders</dt><dd className="font-num text-section font-semibold">{c.orders}</dd></div>
        <div className="flex flex-col-reverse gap-0.5 border-l border-line-soft p-3"><dt className="text-small text-muted-foreground">Came back</dt><dd className="font-num text-section font-semibold">{c.cameBack ? <Badge tone="warn">{c.cameBack}</Badge> : 0}</dd></div>
        <div className="flex flex-col-reverse gap-0.5 border-l border-line-soft p-3"><dt className="text-small text-muted-foreground">Spent</dt><dd className="text-section font-semibold"><Money paise={paise(c.spent)} /></dd></div>
      </dl>
      <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
        <dt className="text-muted-foreground">First order</dt><dd>{dayWords(c.firstAt, now)}</dd>
        <dt className="text-muted-foreground">Pays</dt><dd>{paysWords(c.cod, c.online)}</dd>
        <dt className="text-muted-foreground">Order updates</dt><dd>{c.updates ? `Agreed at checkout, ${dayWords(c.updates.at, now).replace(/^(Today|Yesterday)$/, (w) => w.toLowerCase())}` : 'Not asked'}</dd>
        <dt className="text-muted-foreground">EkCode</dt><dd>{c.ekcode ? 'Signs in with EkCode' : 'Not signed in'}</dd>
        {c.oldStore ? <><dt className="text-muted-foreground">Old store</dt><dd>{c.oldStore} {c.oldStore === 1 ? 'order' : 'orders'}</dd></> : null}
      </dl>
      <ul className="divide-y divide-line-soft" aria-label={`Orders from ${c.name}`}>
        {c.orderList.map((o) => (
          <li key={o.id}>
            <Link href={`/console/orders/${o.number}`} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-2.5 text-sm hover:underline">
              <span className="font-num">{prefix ? `${prefix}-` : ''}{o.number}</span>
              <span className="text-muted-foreground">{dayWords(o.placedAt, now)} · <Money paise={paise(o.total)} /></span>
              <Badge tone={STATE[o.state].tone}>{STATE[o.state].label}</Badge>
            </Link>
          </li>
        ))}
      </ul>
    </RecordFrame>
  )
}
