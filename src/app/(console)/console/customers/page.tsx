import Link from 'next/link'
import { ChipLink } from '@/components/data/chip-link'
import { DataTable, DataTableBody, DataTableHead, DataTableRow, Td } from '@/components/data/data-table'
import { Money } from '@/components/data/numeric'
import { Pager } from '@/components/data/pager'
import { SearchField } from '@/components/data/search-field'
import { PageHeader } from '@/components/layout/page-header'
import { Badge } from '@/components/ui/badge'
import { button } from '@/components/ui/button'
import { Empty, NoMatch } from '@/components/ui/empty'
import { Panel } from '@/components/ui/panel'
import { CHIP_WORDS, CHIPS, CUSTOMERS_PAGE, isChip, phoneText, readSearch, type Chip } from '@/domains/customers/list'
import { paise } from '@/domains/money/paise'
import { MAX_SEARCH } from '@/domains/orders/search'
import { ANY_MEMBER, requireMember } from '@/lib/auth/require-member'
import { errName } from '@/lib/log'
import { customersPage, customerView } from '@/lib/queries/customers-list'
import { orderPrefixFor } from '@/lib/queries/orders'
import { CustomerSide } from './_components/customer-side'
import { dayWords } from './_components/when'

// =============================================================================
// FILE: src/app/(console)/console/customers/page.tsx — CONSOLE › CUSTOMERS (Customers CM·1; spec docs/specs/2026-11-29-customers.md;
// mockup docs/mockups/2026-11-29-customers.html § List, Quick look, Came back, No match, No customers yet). Everyone with a
// placed order, one row per phone, figures from their orders (src/lib/queries/customers-list.ts). Who: shop.work (owner,
// admin, staff, partner), as Orders; never the accountant or a Builder. The view is in the address: ?chip=&q=&page=&id=.
// =============================================================================

export const metadata = { title: 'Customers' }
export const dynamic = 'force-dynamic'

type SP = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''

export default async function CustomersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const auth = await requireMember(ANY_MEMBER)
  if (!auth.ok) return <Panel title={auth.message} />
  const sp = await searchParams
  const tenantId = auth.membership.tenantId
  const now = new Date()
  const chip: Chip = isChip(one(sp.chip)) ? (one(sp.chip) as Chip) : 'all'
  const q = one(sp.q).trim().slice(0, MAX_SEARCH)
  const asked = Number(one(sp.page))
  const page = Number.isSafeInteger(asked) ? Math.min(Math.max(1, asked), 1_000) : 1
  const id = one(sp.id)
  const log = (err: unknown) => { console.error('[customers]', errName(err)); return null }
  const [list, open, prefix] = await Promise.all([
    customersPage(tenantId, { chip, q, page, now }).catch(log),
    id ? customerView(tenantId, id, now).catch(log) : null,
    orderPrefixFor(tenantId).catch(() => ''),
  ])
  if (!list) return <><PageHeader title="Customers" /><Panel title="We couldn’t load customers">Try again in a minute.</Panel></>

  const base = (o: { chip?: Chip; q?: string; page?: number; id?: string | null }) => {
    const p = new URLSearchParams()
    const c = o.chip ?? chip, s = o.q ?? q, n = o.page ?? 1
    if (c !== 'all') p.set('chip', c)
    if (s) p.set('q', s)
    if (n > 1) p.set('page', String(n))
    if (o.id) p.set('id', o.id)
    const qs = p.toString()
    return `/console/customers${qs ? `?${qs}` : ''}`
  }
  const here = base({ page })
  const n = (x: number) => x.toLocaleString('en-IN')
  const searching = readSearch(q).kind !== 'none'
  const at = open ? list.rows.findIndex((r) => r.id === open.id) : -1
  const prev = at > 0 ? list.rows[at - 1]!.id : null, next = at >= 0 && at < list.rows.length - 1 ? list.rows[at + 1]!.id : null

  if (list.counts.all === 0 && !searching) {
    return <><PageHeader title="Customers" /><Empty picto="owner" title="Customers appear with their first order"><Link href="/console/import" className={button({ variant: 'secondary' })}>Bring your store</Link></Empty></>
  }
  return (
    <>
      <PageHeader title="Customers" meta={<span className="font-num">{n(list.counts.all)} {list.counts.all === 1 ? 'customer' : 'customers'}</span>} />
      <div className={`flex flex-col gap-3 ${open ? 'max-md:hidden md:pr-100' : ''}`}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex w-full min-w-0 sm:w-72"><SearchField label="Search customers" placeholder="Name or phone" value={q} {...(q ? { clearHref: base({ q: '' }) } : {})} {...(chip !== 'all' ? { hidden: { chip } } : {})} /></div>
          <nav aria-label="Customers to show" className="flex flex-wrap gap-1.5">
            {CHIPS.map((c) => <ChipLink key={c} href={base({ chip: c })} current={chip === c}>{CHIP_WORDS[c]} <span className="font-num text-small opacity-70">{n(list.counts[c])}</span></ChipLink>)}
          </nav>
        </div>
        {list.rows.length === 0 ? (
          <NoMatch title={searching ? `No customer with ${q}` : `No customers in ${CHIP_WORDS[chip]}`}><Link href="/console/customers" className={button({ variant: 'secondary' })}>{searching ? 'Clear search' : 'Show all customers'}</Link></NoMatch>
        ) : (
          <>
            <DataTable label="Customers">
              <DataTableHead><th>Customer</th><th className="text-right">Orders</th><th className="text-right">Delivered</th><th className="text-right">Came back</th><th className="text-right">Spent</th><th>Last order</th></DataTableHead>
              <DataTableBody>
                {list.rows.map((r) => (
                  <DataTableRow key={r.id} selected={r.id === open?.id} tall>
                    <Td cell="a"><Link href={base({ page, id: r.id })} data-row-link className="font-medium hover:underline">{r.name}</Link>
                      <span className="block font-num text-small text-muted-foreground">{phoneText(r.phone)}</span></Td>
                    <Td cell="b" label="Orders" className="text-right font-num">{r.orders}</Td>
                    <Td cell="hide" label="Delivered" className="text-right font-num">{r.delivered}</Td>
                    <Td cell="c" label="Came back" className="text-right font-num">{r.cameBack ? <Badge tone="warn">{r.cameBack}</Badge> : 0}</Td>
                    <Td cell="d" label="Spent" className="text-right"><Money paise={paise(r.spent)} /></Td>
                    <Td cell="e" label="Last order">{dayWords(r.lastAt, now)}</Td>
                  </DataTableRow>
                ))}
              </DataTableBody>
            </DataTable>
            <Pager first={(page - 1) * CUSTOMERS_PAGE + 1} shown={list.rows.length} total={searching || chip !== 'all' ? (list.more ? `${n(page * CUSTOMERS_PAGE)}+` : n((page - 1) * CUSTOMERS_PAGE + list.rows.length)) : list.counts.all}
              {...(page > 1 ? { prevHref: base({ page: page - 1 }) } : {})} {...(list.more ? { nextHref: base({ page: page + 1 }) } : {})} />
          </>
        )}
      </div>
      {open
        ? <CustomerSide c={open} now={now} prefix={prefix} closeHref={here} {...(prev ? { prevHref: base({ page, id: prev }) } : {})} {...(next ? { nextHref: base({ page, id: next }) } : {})} />
        : id ? <Panel title="We couldn’t find that customer"><Link href={base({ page })} className={button({ variant: 'secondary' })}>Back to customers</Link></Panel> : null}
    </>
  )
}
