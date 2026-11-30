'use client'

import { Eye } from 'lucide-react'
import { Marked } from '@/components/data/marked'
import { OrderPeek } from './order-peek'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { DataTable, DataTableBody, DataTableHead, Td } from '@/components/data/data-table'
import { Name } from '@/components/data/name'
import { Money } from '@/components/data/numeric'
import { Badge, Tag } from '@/components/ui/badge'
import { BulkBar } from '@/components/data/bulk-bar'
import { FIELD_BOX } from '@/components/ui/field'
import { Button, button } from '@/components/ui/button'
import { KeySheet } from '@/components/ui/key-sheet'
import { useToast } from '@/components/ui/toast'
import { useShortcuts, useShortcutsEnabled } from '@/components/ui/use-shortcuts'
import type { Paise } from '@/domains/money/paise'
import { MAX_DOCUMENTS } from '@/domains/orders/print-cap'
import { confirmKey } from '@/domains/ui/shortcuts'
import { cn } from '@/lib/utils'
import { confirmMany, confirmOrder, deliverMany, deliverOrder, holdMany, holdOrder, shipOrder, undoMany, undoOrderAction, undoOutcomeAction, undoOutcomeMany, type BulkResult } from '../actions'
import { pdfHref, printHref, RISK_LABEL, type Tone } from './labels'
import { drawnNow, settle } from '@/lib/settle'

// =============================================================================
// FILE: src/app/(console)/console/orders/_components/queue.tsx
//
// THE ORDERS QUEUE'S HANDS (1D·4b): row focus, selection, the keys, bulk
// confirm and Undo. The server page reads and labels the rows; this only
// acts, through the actions in ../actions.ts (roles and risk are checked
// there, never trusted from here). Confirm and Hold are instant: the row says
// so at once, before the server answers; the next key press queues behind the
// last; the toast offers Undo for 8 s; the action's own reply redraws the page
// (rerender in the action), the nav's pill with it; a refusal takes the row's
// mark off and says why.
// =============================================================================

export type QueueRow = {
  id: string; n: number; number: string; href: string; customer: string; place: string
  payment: { label: string; tone: Tone; icon: 'cod' | 'prepaid' }; state: { label: string; tone: Tone }; doNotCollect: boolean
  risk: 'low' | 'medium' | 'high' | 'unknown'; canConfirm: boolean; canHold: boolean; canPrint: boolean; total: number; placed: string; placedAt: string; dimmed: boolean
  /** Ship S·0: the row's one shipping step for THIS member (packed → Mark shipped; on its way → Delivered), or none. */
  shipStep: 'ship' | 'deliver' | null
  /** What a search matched, for the mark (N1c): the text shown and where it came from. */
  matched?: { field: 'number' | 'name' | 'phone' | 'awb'; text: string } | null
}

function Rows({ rows, label, slipSize: shopSize, query }: { rows: QueueRow[]; label: string; slipSize: 'a4' | 'label'; query?: string }) {
  const router = useRouter()
  const toast = useToast()
  const [enabled, setEnabled] = useShortcutsEnabled()
  const [keys, setKeys] = useState(false)
  // No row has focus until the person moves to one: the first j lands on the FIRST row (found by e2e, 2026-11-07).
  const [at, setAt] = useState(-1)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  // OPTIMISTIC ROWS (speed 1·6, owner call 4): id → what was just asked, shown at once, before the server answers. A plain
  // state overlay cleared by the reply, not useOptimistic: a transition around a console action still fails to settle
  // now and then on Next 15.5 (e2e 92-transition-probe, 2026-11-30: 1 of 20), and useOptimistic's marks live only as long
  // as every transition in flight; here a refusal takes its own mark off at once.
  const [done, setDone] = useState<Record<string, string>>({})
  // Asked and not answered yet: their marks outlive fresh rows (an earlier confirm's reply), the rest go with them (the
  // server's rows say where each order really is, else a held row would refuse c).
  const asking = useRef(new Set<string>())
  useEffect(() => { setDone((d) => Object.fromEntries(Object.entries(d).filter(([id]) => asking.current.has(id)))) }, [rows])
  // The next key press is never refused (F14: "Still saving the last change…"): Next runs a client's actions one at a
  // time, so each write waits its turn there; its rows stay marked until it is answered.
  const inTurn = <T,>(ids: string[], job: () => Promise<T>): Promise<T> => {
    for (const id of ids) asking.current.add(id)
    return job().finally(() => { for (const id of ids) asking.current.delete(id) })
  }
  /** After an answer: ok, the reply redraws the page (settle refreshes only if that never lands); refused, the page as it
   *  is now (a refusal draws nothing). */
  const after = (ok: boolean, since: number) => { if (ok) settle(router, since); else router.refresh() }
  const lastUndo = useRef<(() => Promise<{ ok: boolean; error?: string }>) | null>(null)
  // The table's rows, found inside a wrapper this component owns (DataTableBody takes no ref).
  const wrap = useRef<HTMLDivElement>(null)

  // Which row has focus, from the page itself (state can lag one render behind a click; found by e2e).
  const trs = () => [...(wrap.current?.querySelectorAll<HTMLElement>('tbody tr') ?? [])]
  const focused = () => { const i = trs().indexOf((document.activeElement as HTMLElement | null)?.closest('tr') as HTMLElement); return i >= 0 ? i : at }
  const focusRow = (i: number) => {
    const n = Math.max(0, Math.min(rows.length - 1, i)); setAt(n)
    trs()[n]?.focus()
  }
  const toggle = (id: string) => setPicked((p) => { const s = new Set(p); if (s.has(id)) s.delete(id); else s.add(id); return s })
  const unmark = (ids: string[]) => setDone((d) => Object.fromEntries(Object.entries(d).filter(([k]) => !ids.includes(k))))
  // An undo runs once: from the toast or from z, whichever comes first.
  const undoable = (eventIds: string[], ids: string[], outcome = false) => {
    const undo = async () => {
      if (lastUndo.current === undo) lastUndo.current = null
      // One request for a bulk undo, never one per order (they would queue behind each other). An outcome (Shipped,
      // Delivered) is undone through its own guarded action.
      return inTurn(ids, async () => {
        const since = drawnNow()
        const r = await (outcome
          ? (eventIds.length === 1 ? undoOutcomeAction(eventIds[0]!) : undoOutcomeMany(eventIds))
          : eventIds.length === 1 ? undoOrderAction(eventIds[0]!) : undoMany(eventIds))
          .catch(() => ({ ok: false as const, error: 'We couldn’t undo that. Open the order to see where it is.' }))
        unmark(ids); after(r.ok, since)
        return r.ok ? { ok: true } : { ok: false, error: r.error }
      })
    }
    return undo
  }
  const OFFLINE = 'We couldn’t save that. Check your connection. Nothing was changed.'
  /** One row's write: its mark at once, the write in turn; a refusal takes the mark off and says why. */
  function one(row: QueueRow, mark: string, call: () => Promise<{ ok: true; eventId: string } | { ok: false; error: string; by?: { email: string | null; at: string } }>, said: string, outcome = false) {
    if (done[row.id]) return
    setDone((d) => ({ ...d, [row.id]: mark }))
    void inTurn([row.id], async () => {
      const since = drawnNow()
      const r = await call().catch(() => ({ ok: false as const, error: OFFLINE }))
      if (!r.ok) {
        unmark([row.id])
        const by = 'by' in r ? r.by : undefined
        const who = by ? ` by ${by.email ?? 'someone'} at ${new Date(by.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}` : ''
        toast.error(`${row.number}: ${r.error}${who}${outcome ? '' : '.'}`)
        after(false, since)
        return
      }
      after(true, since)
      const undo = undoable([r.eventId], [row.id], outcome); lastUndo.current = undo
      toast({ text: said, undo })
    })
  }

  function act(row: QueueRow, what: 'confirm' | 'hold') {
    one(row, what === 'confirm' ? 'Confirmed' : 'On hold', () => (what === 'confirm' ? confirmOrder(row.id) : holdOrder(row.id)),
      `${row.number} ${what === 'confirm' ? 'confirmed' : 'put on hold'}.`)
  }

  function step(row: QueueRow) {
    if (!row.shipStep) return
    one(row, row.shipStep === 'ship' ? 'On the way' : 'Delivered', () => (row.shipStep === 'ship' ? shipOrder(row.id) : deliverOrder(row.id)),
      row.shipStep === 'ship' ? `${row.number} is on the way.` : `${row.number} marked delivered.`, true)
  }

  /** A selection's write: every row it will move marked at once, the write in turn; rows it did not move lose their mark.
   *  The toast: `head`'s words, then the first failure in its own words (the count for the rest), never a generic one. */
  function many(ids: string[], mark: string, call: () => Promise<BulkResult>, head: (r: Extract<BulkResult, { ok: true }>) => string[], outcome = false) {
    setDone((d) => ({ ...d, ...Object.fromEntries(ids.map((id) => [id, mark])) }))
    setPicked(new Set())
    void inTurn(ids, async () => {
      const since = drawnNow()
      const r = await call().catch((): BulkResult => ({ ok: false, error: OFFLINE })) // one transaction: nothing at all was changed
      const moved = r.ok ? r.done.map((c) => c.id) : []
      unmark(ids.filter((id) => !moved.includes(id)))
      after(moved.length > 0, since)
      if (!r.ok) { toast.error(r.error); return }
      const parts = head(r), f = r.failed[0]
      if (f) parts.push(`${rows.find((x) => x.id === f.id)?.number ?? 'One order'}: ${f.error}${r.failed.length > 1 ? ` (and ${r.failed.length - 1} more)` : ''}`)
      const undo = moved.length ? undoable(r.done.map((c) => c.eventId), moved, outcome) : undefined
      lastUndo.current = undo ?? null
      toast({ text: parts.join(' '), undo })
    })
  }

  function bulkDelivered() {
    const ids = rows.filter((r) => picked.has(r.id) && r.shipStep === 'deliver').map((r) => r.id)
    if (!ids.length) { toast.error('None of the selected orders is On the way.'); return }
    many(ids, 'Delivered', () => deliverMany(ids), (r) => [`Marked ${r.done.length} delivered.`], true)
  }

  function bulk(what: 'confirm' | 'hold') {
    const ids = rows.filter((r) => picked.has(r.id) && (what === 'confirm' ? r.canConfirm : r.canHold)).map((r) => r.id)
    if (!ids.length) { toast.error(what === 'confirm' ? 'None of the selected orders can be confirmed.' : 'None of the selected orders can be put on hold.'); return }
    // High risk is the server's call (it skips them); only the rows it will move are marked: it says High here too.
    const marked = what === 'confirm' ? ids.filter((id) => rows.find((x) => x.id === id)?.risk !== 'high') : ids
    many(marked.length ? marked : ids, what === 'confirm' ? 'Confirmed' : 'On hold', () => (what === 'confirm' ? confirmMany(ids) : holdMany(ids)), (r) => [
      `${what === 'confirm' ? 'Confirmed' : 'Put on hold'} ${r.done.length}.`,
      ...(r.skippedHigh ? [`Skipped ${r.skippedHigh} high-risk order${r.skippedHigh === 1 ? '' : 's'}. Open ${r.skippedHigh === 1 ? 'it' : 'them'} to decide.`] : []),
    ])
  }

  const here = () => { const i = focused(); return i >= 0 ? rows[i] : undefined }
  // Quick look (N1c·4): which row it shows; ↑ ↓ in it move to the next row (and keep the row in view), Esc gives the row focus back.
  const [peekAt, setPeekAt] = useState<number | null>(null)
  useEffect(() => { setPeekAt(null) }, [rows])
  const peekMove = (by: 1 | -1) => setPeekAt((i) => { if (i === null) return i; const n = Math.max(0, Math.min(rows.length - 1, i + by)); setAt(n); trs()[n]?.scrollIntoView({ block: 'nearest' }); return n })
  const peekClose = () => { const i = peekAt; setPeekAt(null); if (i !== null) focusRow(i) }
  useShortcuts(enabled, {
    next: () => focusRow(focused() + 1), previous: () => focusRow(Math.max(0, focused() - 1)),
    select: () => { const r = here(); if (r) toggle(r.id) },
    open: () => { const r = here(); if (r) router.push(r.href) },
    peek: () => { const i = focused(); if (i >= 0) setPeekAt(i) },
    confirm: () => { const r = here(); if (!r) return; if (confirmKey(r) === 'open') router.push(r.href); else void act(r, 'confirm') },
    hold: () => { const r = here(); if (r?.canHold) void act(r, 'hold') },
    print: () => { const r = here(); if (r?.canPrint) router.push(printHref('slip', [r.n])); else if (r) toast.error(`${r.number} has no packing slip yet.`) },
    undo: () => { const u = lastUndo.current; if (u) void u().then((x) => (x.ok ? toast.ok('Undone.') : toast.error(x.error ?? 'We couldn’t undo that.'))) },
    search: () => document.querySelector<HTMLInputElement>('input[type="search"]')?.focus(),
    help: () => setKeys(true),
  })

  const count = picked.size
  const onWay = rows.some((r) => picked.has(r.id) && r.shipStep === 'deliver'), others = rows.some((r) => picked.has(r.id) && (r.canConfirm || r.canHold))
  // At most a print page's worth (a queue page is 50 rows today; the cap says so if that changes).
  const printable = rows.filter((r) => picked.has(r.id) && r.canPrint).map((r) => r.n).slice(0, MAX_DOCUMENTS)
  // A4 or the 4×6 label: the shop's default (Settings › Invoices and slips), then this device's last choice (a printer belongs
  // to a desk, not to an account).
  const [slipSize, setSlipSize] = useState<'a4' | 'label'>(shopSize)
  useEffect(() => { try { const v = localStorage.getItem('frrata:slip-size'); if (v === 'label' || v === 'a4') setSlipSize(v) } catch { /* private mode */ } }, [])
  const pickSize = (v: 'a4' | 'label') => { setSlipSize(v); try { localStorage.setItem('frrata:slip-size', v) } catch { /* private mode */ } }
  return (
    <>
      {count > 0 ? (
        <BulkBar count={count} label="Selected orders">
          {/* What the picked rows can take: Delivered for those on their way; Confirm and Hold for the rest (a mixed pick on All). */}
          {onWay ? <Button size="sm" onClick={() => bulkDelivered()}>Mark delivered</Button> : null}
          {others ? <><Button size="sm" variant={onWay ? 'secondary' : 'primary'} onClick={() => bulk('confirm')}>Confirm {count}</Button>
            <Button size="sm" variant="secondary" onClick={() => bulk('hold')}>Put on hold</Button></> : null}
          {/* Slips for the selected orders that have one, in the queue's order (the print page takes at most 50). */}
          {printable.length ? <Link prefetch={false} href={printHref('slip', printable)} className={button({ variant: 'secondary', size: 'sm' })}>Print {printable.length === 1 ? 'slip' : `${printable.length} slips`}</Link> : null}
          {/* The same slips as one PDF, on A4 or a 4×6 thermal label (Documents D1); the size is remembered on this device. */}
          {printable.length ? <>
            <a href={pdfHref('slip', printable, slipSize)} className={button({ variant: 'secondary', size: 'sm' })}>Download {printable.length === 1 ? 'slip' : `${printable.length} slips`} (PDF)</a>
            <label className="sr-only" htmlFor="slip-size">Slip size</label>
            <select id="slip-size" value={slipSize} onChange={(e) => pickSize(e.target.value === 'label' ? 'label' : 'a4')} className={`${FIELD_BOX} h-11 px-2 text-label md:h-7.5`}>
              <option value="a4">A4</option><option value="label">4×6 label</option>
            </select>
          </> : null}
          <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button>
        </BulkBar>
      ) : null}
      <div ref={wrap}>
      <DataTable label={label}>
        <DataTableHead>
          <th className="w-10"><span className="sr-only">Select</span></th><th>Order</th><th>Shopper</th><th>Payment</th><th>Status</th><th className="text-right">Total</th><th>Placed</th>
        </DataTableHead>
        <DataTableBody>
          {rows.map((r, i) => {
            const now = done[r.id]
            return (
              <tr key={r.id} role="row" data-order-row="" tabIndex={i === Math.max(at, 0) ? 0 : -1} onFocus={() => setAt(i)}
                className={cn('border-b border-line-soft last:border-0 focus-visible:bg-side md:[&>td]:h-12 [&>td]:px-3 [&>td]:py-1.5', (r.dimmed || now) && 'text-muted-foreground', picked.has(r.id) ? 'bg-select' : 'hover:bg-side')}>
                <Td cell="hide"><input type="checkbox" aria-label={`Select ${r.number}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)}  /></Td>
                {/* No prefetch: 50 row links would be 50 server renders on every visit (found by e2e under the stress data, 2026-11-07). */}
                <Td cell="a"><Link data-row-link prefetch={false} href={r.href} className="inline-flex min-h-6 items-center whitespace-nowrap font-num font-semibold">{r.matched?.field === 'number' ? <Marked text={r.number} query={query} digits /> : r.number}</Link>
                  {/* Quick look on a desktop (Space does the same on a focused row). */}
                  <button type="button" aria-label={`Quick look ${r.number}`} onClick={() => setPeekAt(i)} className="ml-1 hidden size-6 place-items-center rounded-sm align-middle text-muted-foreground hover:bg-accent hover:text-foreground md:inline-grid"><Eye aria-hidden="true" className="size-3.5" /></button>
</Td>
                <Td cell="c"><span data-o-name="" className="line-clamp-2">{r.customer ? <Name mark={r.matched?.field === 'name' ? <Marked text={r.customer} query={query} /> : undefined}>{r.customer}</Name> : '—'}</span>
                  {/* A phone or a tracking number found by a search shows under the name, the match marked (N1c, as drawn). */}
                  {r.matched?.field === 'phone' || r.matched?.field === 'awb' ? <span data-o-match="" className="block font-num text-small text-muted-foreground"><Marked text={r.matched.text} query={query} digits={r.matched.field === 'phone'} /></span> : null}
                  <span data-o-place="" className="block text-small text-muted-foreground">{r.place}</span></Td>
                {/* Neel § Screens · Orders: how it is paid as a Tag; where it is, and its risk, in the status cell (d). On a
                    phone each sits on a line of its own under the customer (they do not fit beside it at 390 px). */}
                {/* On a phone only "Do not collect cash" stays: how it is paid is in quick look and the order page. */}
                <Td cell={r.doNotCollect ? 'e' : 'hide'}><span className="flex flex-wrap items-center gap-1.5">
                  <Tag>{r.payment.label}</Tag>
                  {r.doNotCollect ? <Badge tone="danger">Do not collect cash</Badge> : null}
                </span></Td>
                {/* One status cell at every width: on a phone it is line 2's badges (cell d), the ship step with it. */}
                <Td cell="d"><span className="flex flex-wrap items-center gap-1.5">{status(r, now)}
                  {r.shipStep && !now ? <Button size="sm" variant="secondary" onClick={() => void step(r)}>{r.shipStep === 'ship' ? 'Mark shipped' : 'Mark delivered'}<span className="sr-only"> {r.number}</span></Button> : null}
                </span></Td>
                <Td cell="b" className="text-right"><Money paise={r.total as Paise} /></Td>
                <Td cell="hide" className="whitespace-nowrap text-sm text-muted-foreground"><time dateTime={r.placedAt}>{r.placed}</time></Td>
              </tr>
            )
          })}
        </DataTableBody>
      </DataTable>
      </div>
      {/* The sheet holds the switch that turns single-key shortcuts off (WCAG 2.1.4), so a pointer reaches it too. */}
      <button type="button" onClick={() => setKeys(true)} aria-keyshortcuts="?" className="inline-flex min-h-6 items-center self-start text-xs text-muted-foreground underline underline-offset-2">Keyboard shortcuts</button>
      {peekAt !== null && rows[peekAt] ? <OrderPeek n={rows[peekAt]!.n} label={rows[peekAt]!.number} onClose={peekClose} onMove={peekMove} /> : null}
      <KeySheet open={keys} onClose={() => setKeys(false)} enabled={enabled} onEnabled={setEnabled} only={['next', 'previous', 'select', 'open', 'peek', 'confirm', 'hold', 'undo', 'search', 'help', 'rail']} />
    </>
  )
}

/** Where the order is, and its risk while it waits to be decided (a chip each; "Risk unavailable" in words). */
function status(r: QueueRow, now: string | undefined) {
  return <>
    {now ? <Badge tone="info">{now}</Badge> : <Badge tone={r.state.tone}>{r.state.label}</Badge>}
    {r.risk === 'low' ? null : r.risk === 'unknown' ? <Badge>Risk unavailable</Badge>
      : <Badge tone={r.risk === 'high' ? 'danger' : 'warn'}>{RISK_LABEL[r.risk]} risk</Badge>}
  </>
}

/** The queue, or `empty` when the tab has no rows. The console layout's Toaster is above both, so a toast's Undo survives the last row leaving. */
export function Queue({ rows, label, empty, slipSize, query }: { rows: QueueRow[]; label: string; empty: React.ReactNode; slipSize: 'a4' | 'label'; query?: string }) {
  return rows.length ? <Rows rows={rows} label={label} slipSize={slipSize} query={query} /> : empty
}
