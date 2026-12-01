'use client'

import { Search, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { cloneElement, isValidElement, useEffect, useId, useRef, useState, useTransition, type ReactElement, type ReactNode } from 'react'
import { Pager } from '@/components/data/pager'
import { Panel } from '@/components/ui/panel'
import { hrefFor, type ListQuery } from '@/domains/catalogue/list-query'
import { emptyWords } from './list-words'
import type { Row } from './product-table'

// =============================================================================
// FILE: src/app/(console)/console/products/_components/products-live.tsx — THE PRODUCTS LIST'S SEARCH AND ITS ROWS
// (speed plan 1·10, F22; Neel N1c; the same shape as Orders' orders-list.tsx).
//
// One island owns what a search changes: the rows, the pager and the empty line. The box asks ../rows 150 ms after the
// last key (the one in flight aborted) and writes ?q= with history.replaceState: no page render per key. The server's
// rows win whenever they arrive (an action's refresh, a tab, Back, a reload). Enter asks at once. Esc clears. If the
// rows route refuses or fails (a partner's Builder, a network error) the page is asked instead, as before.
// =============================================================================

const DEBOUNCE_MS = 150
type Live = { q: string; rows: Row[]; total: number; more: boolean }

export function ProductsLive({ query, sort, table, pager, shown }: {
  query: ListQuery
  /** Sort, beside the box (server-made). */
  sort: ReactNode
  /** The table as the page made it (rows and collections); live rows replace its `rows`. */
  table: ReactNode
  /** The pager as the page made it. */
  pager: ReactNode
  /** How many rows the page holds. */
  shown: number
}) {
  const router = useRouter()
  const id = useId()
  const [q, setQ] = useState(query.q)
  const [live, setLive] = useState<Live | null>(null)
  const [loading, setLoading] = useState(false)
  const [, start] = useTransition()
  const inflight = useRef<AbortController | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // The server's answer is the truth: a fresh render replaces what was typed live.
  useEffect(() => { setLive(null); setQ(query.q) }, [table, query.q])
  useEffect(() => () => { inflight.current?.abort(); if (timer.current) clearTimeout(timer.current) }, [])

  const type = (next: string) => {
    setQ(next)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void find(next), DEBOUNCE_MS)
  }
  const now = (next: string) => { if (timer.current) clearTimeout(timer.current); void find(next) }

  async function find(next: string) {
    inflight.current?.abort()
    const qq = next.trim().replace(/\s+/g, ' ')
    const href = hrefFor(query, { q: qq, page: 1 })
    window.history.replaceState(window.history.state, '', href)
    if (qq === query.q) { setLive(null); return } // back to what the page holds
    const ctl = new AbortController(); inflight.current = ctl
    setLoading(true)
    try {
      const u = new URL(href, window.location.origin)
      const res = await fetch(`/console/products/rows${u.search}`, { signal: ctl.signal, headers: { accept: 'application/json' } })
      if (!res.ok) throw new Error(String(res.status))
      const body = await res.json() as { rows: Row[]; total: number; more: boolean }
      if (!ctl.signal.aborted) setLive({ q: qq, rows: body.rows, total: body.total, more: body.more })
    } catch (err) {
      // No rows route for this person, or it failed: the page answers, as it always did.
      if ((err as Error).name !== 'AbortError') start(() => router.replace(href, { scroll: false }))
    } finally {
      if (inflight.current === ctl) setLoading(false)
    }
  }

  const liveQuery: ListQuery = { ...query, q: live?.q ?? query.q, page: 1 }
  const body = live
    ? (live.rows.length ? (isValidElement(table) ? cloneElement(table as ReactElement<{ rows: Row[] }>, { rows: live.rows, key: `live:${live.q}` }) : table) : <Panel title={emptyWords(liveQuery)} />)
    : (shown ? table : <Panel title={emptyWords(query)} />)
  return (
    <>
      <div className="my-3 flex flex-wrap items-center gap-2">
        <form role="search" aria-busy={loading || undefined} data-pending={loading || undefined} className="flex min-w-0 flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); now(q) }}>
          <label htmlFor={id} className="sr-only">Search products</label>
          <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-md border border-input bg-card px-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring md:h-9 md:max-w-md">
            <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <input id={id} name="q" type="search" value={q} maxLength={60} autoComplete="off" placeholder="Search name, SKU or tag"
              onChange={(e) => type(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && q) { e.preventDefault(); type('') } }}
              className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none" />
            {q && <button type="button" aria-label="Clear search" onClick={() => type('')} className="relative inline-grid size-6 place-items-center rounded-sm text-muted-foreground after:absolute after:-inset-2.5 hover:text-foreground md:after:inset-0"><X aria-hidden="true" className="size-4" /></button>}
          </div>
          <span role="status" className="sr-only">{loading ? 'Searching' : ''}</span>
        </form>
        {sort}
      </div>
      {body}
      <div className="mt-3">
        {live
          ? <Pager first={1} shown={live.rows.length} total={live.total} nextHref={live.more ? hrefFor(liveQuery, { page: 2 }) : undefined} />
          : pager}
      </div>
    </>
  )
}
