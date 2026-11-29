'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Section } from '@/components/layout/section'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropZone } from '@/components/ui/drop-zone'
import { FIELD } from '@/components/ui/field'
import { useToast } from '@/components/ui/toast'
import { matchColumns } from '@/domains/catalogue/import/fields'
import { compactMapping } from '@/domains/catalogue/import/limits'
import { fileChunks, type Checked } from '@/domains/catalogue/import/plan'
import type { SheetRow } from '@/domains/catalogue/import/group'
import type { Sheet } from '@/domains/catalogue/import/sheet'
import { csvCell } from '@/domains/csv'
import { columnsToSend, readCustomers, readPastOrders, recognise, type FileKind, type Platform } from '@/domains/import/store'
import { checkImport, importChunk, startImport, type SeenList } from '../../products/import/actions'
import { Bar } from '../../products/import/_components/parts'
import { readFile } from '../../products/import/_components/read-file'
import { startStoreFile, storeFileChunk, undoStoreRun } from '../actions'

// =============================================================================
// BRING YOUR STORE, IN THE BROWSER (SI·1 task 7; mockup docs/mockups/2026-11-29-store-import.html). Start → Files → Check →
// Importing → Done. Every file is read here (nothing is sent until Import); each is told by its own columns. Products go
// through Products › Import's own actions (checked and written by the server's rules); customers and past orders send only
// the columns their purpose needs (domains/import/store.ts columnsToSend), in chunks of whole orders, and the server reads
// them again. One run: the first job's id groups the rest, and Undo removes the run.
// =============================================================================

type Item = { name: string; hash: string; sheet: Sheet; kind: FileKind | null; platform: Platform }
type Kinded = Item & { kind: FileKind }
type Plan = { item: Kinded; on: boolean; count: number; fix: { row: number; column: string; message: string }[]; extra?: { inShop?: number; older?: number }; product?: { mapping: ReturnType<typeof matchColumns>; chunks: SheetRow[][]; checked: Checked } }
type Progress = Record<FileKind, { done: number; total: number; added: number } | undefined>
type Step = { at: 'start' } | { at: 'files'; platform: Platform } | { at: 'check'; platform: Platform; plans: Plan[] } | { at: 'run'; plans: Plan[]; progress: Progress; error?: string } | { at: 'done'; runId: string; added: Record<FileKind, number>; fix: number }

const KIND_WORDS: Record<FileKind, string> = { products: 'Products', customers: 'Customers', past_orders: 'Past orders' }
const ORDER = ['products', 'customers', 'past_orders'] as const
const MB = 1024 * 1024
const n = (x: number) => x.toLocaleString('en-IN')
const EXPORTS: Record<Platform, { kind: FileKind; path: string; emailed?: string }[]> = {
  shopify: [{ kind: 'products', path: 'Products › Export › All products' }, { kind: 'customers', path: 'Customers › Export › All customers', emailed: 'Emailed' }, { kind: 'past_orders', path: 'Orders › Export › All orders', emailed: 'Emailed' }],
  woocommerce: [{ kind: 'products', path: 'Products › Export' }, { kind: 'customers', path: 'Analytics › Customers › Download', emailed: 'Emailed when large' }],
}
const ADMIN: Record<Platform, string> = { shopify: 'https://admin.shopify.com', woocommerce: 'https://wordpress.com/wp-admin' }

/** Rows packed into chunks of at most 400 kB and 2,000 rows, never splitting an order's rows (they share its Name). */
function packRows(rows: SheetRow[], keyAt: number | null): SheetRow[][] {
  const out: SheetRow[][] = []
  let cur: SheetRow[] = [], bytes = 0, lastKey = ''
  for (const r of rows) {
    const key = keyAt === null ? '' : r.cells[keyAt] ?? ''
    const size = r.cells.reduce((t, c) => t + c.length + 4, 16)
    const sameOrder = keyAt !== null && key !== '' && key === lastKey
    if (cur.length && !sameOrder && (bytes + size > 400_000 || cur.length >= 2_000)) { out.push(cur); cur = []; bytes = 0 }
    cur.push(r); bytes += size; lastKey = key
  }
  if (cur.length) out.push(cur)
  return out
}

/** A file's rows as only the columns its kind sends. */
const compact = (item: Kinded) => {
  const idx = columnsToSend(item.kind as Exclude<FileKind, 'products'>, item.platform, item.sheet.headers)
  return { headers: idx.map((i) => item.sheet.headers[i]!), rows: item.sheet.rows.map((r) => ({ n: r.n, cells: idx.map((i) => String(r.cells[i] ?? '').slice(0, 200)) })) }
}

export function StoreImporter({ costs }: { costs: boolean }) {
  const router = useRouter()
  const toast = useToast()
  const [step, setStep] = useState<Step>({ at: 'start' })
  const [items, setItems] = useState<Item[]>([])
  const [reading, setReading] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function add(files: FileList | File[]) {
    if (step.at !== 'files') return
    for (const file of Array.from(files)) {
      setReading(file.name)
      const picked = await readFile(file, () => {}, 25 * MB, 60_000)
      setReading(null)
      if (!picked.ok) { toast.error(picked.error); continue }
      if (items.some((i) => i.hash === picked.hash)) continue
      const rec = recognise(picked.sheet.headers)
      setItems((xs) => [...xs.filter((x) => !(rec && x.kind === rec.kind)), { name: picked.name, hash: picked.hash, sheet: picked.sheet, kind: rec?.kind ?? null, platform: rec?.platform ?? step.platform }])
    }
  }

  async function check(platform: Platform) {
    setBusy(true)
    const plans: Plan[] = []
    try {
      for (const kind of ORDER) {
        const item = items.find((i) => i.kind === kind) as Kinded | undefined
        if (!item) continue
        if (kind === 'products') {
          const mapping = matchColumns(item.sheet.headers, { costs })
          const chunks = fileChunks(mapping, item.sheet.rows)
          const checked: Checked = { products: [], problems: [] }
          let seen: SeenList = { skus: [], gtins: [] }
          for (const rows of chunks) {
            const r = await checkImport({ mapping: compactMapping(mapping), rows, seen })
            if (!r.ok) { toast.error(r.error); return }
            checked.products.push(...r.products); checked.problems.push(...r.problems); seen = r.seen
          }
          plans.push({ item, on: true, count: checked.products.filter((p) => p.state === 'new').length, fix: checked.problems.map((p) => ({ row: p.row, column: p.column, message: p.message })),
            extra: { inShop: checked.products.filter((p) => p.state === 'in_shop').length }, product: { mapping, chunks, checked } })
        } else if (kind === 'customers') {
          const c = compact(item), r = readCustomers(item.platform, c.headers, c.rows)
          plans.push({ item, on: true, count: r.customers.length, fix: r.problems })
        } else {
          const c = compact(item), r = readPastOrders(c.headers, c.rows, new Date()) // clock-ok: a click handler (Check), never rendered
          plans.push({ item, on: true, count: r.orders.length, fix: r.problems, extra: { older: r.older } })
        }
      }
      setStep({ at: 'check', platform, plans })
    } finally { setBusy(false) }
  }

  function downloadFixes(plans: Plan[]) {
    const lines = [['File', 'Row', 'Column', 'What to fix'].map(csvCell).join(','), ...plans.flatMap((p) => p.fix.map((f) => [p.item.name, f.row, f.column, f.message].map(csvCell).join(',')))]
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }))
    a.download = 'Store import - rows to fix.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  async function run(plans: Plan[]) {
    const on = plans.filter((p) => p.on && p.count > 0)
    const progress: Progress = { products: undefined, customers: undefined, past_orders: undefined }
    const added: Record<FileKind, number> = { products: 0, customers: 0, past_orders: 0 }
    let runId: string | null = null
    const show = (error?: string) => setStep({ at: 'run', plans, progress: { ...progress }, ...(error ? { error } : {}) })
    setBusy(true); show()
    try {
      for (const p of on) {
        if (p.product) {
          const { mapping, chunks, checked } = p.product
          const fresh = checked.products.filter((x) => x.state === 'new')
          const s = await startImport({ fileName: p.item.name, hash: p.item.hash, mapping, chunks: chunks.length, products: fresh.length, variants: fresh.reduce((t, x) => t + x.variants, 0) })
          if (!s.ok) return show(s.error)
          runId ??= s.jobId
          progress.products = { done: s.next, total: s.chunks, added: 0 }
          for (let i = s.next; i < s.chunks; i++) {
            const r = await importChunk({ jobId: s.jobId, n: i, rows: chunks[i] })
            if (!r.ok) return show(r.error)
            progress.products = { done: r.next, total: s.chunks, added: r.added }; added.products = r.added; show()
          }
        } else {
          const c = compact(p.item)
          const keyAt = p.item.kind === 'past_orders' ? c.headers.findIndex((h) => h.trim().toLowerCase() === 'name') : null
          const chunks = packRows(c.rows, keyAt)
          const s = await startStoreFile({ kind: p.item.kind, platform: p.item.platform, fileName: p.item.name, hash: p.item.hash, headers: c.headers, chunks: chunks.length, planned: p.count, runId })
          if (!s.ok) return show(s.error)
          runId ??= s.jobId
          progress[p.item.kind] = { done: s.next, total: s.chunks, added: 0 }
          for (let i = s.next; i < s.chunks; i++) {
            const r = await storeFileChunk({ jobId: s.jobId, n: i, rows: chunks[i] })
            if (!r.ok) return show(r.error)
            progress[p.item.kind] = { done: r.next, total: s.chunks, added: r.added }; added[p.item.kind] = r.added; show()
          }
        }
      }
      if (runId) setStep({ at: 'done', runId, added, fix: on.reduce((t, p) => t + p.fix.length, 0) })
      router.refresh()
    } finally { setBusy(false) }
  }

  async function undo(runId: string) {
    setBusy(true)
    const r = await undoStoreRun(runId)
    setBusy(false)
    if (!r.ok) return toast.error(r.error)
    toast.ok(`Import undone. ${n(r.products.deleted)} drafts, ${n(r.customers.deleted)} customers and ${n(r.pastOrders)} past orders removed.`)
    setItems([]); setStep({ at: 'start' }); router.refresh()
  }

  if (step.at === 'start') return (
    <div className="grid gap-3 sm:grid-cols-2">
      {(['shopify', 'woocommerce'] as const).map((p) => (
        <button key={p} type="button" onClick={() => setStep({ at: 'files', platform: p })}
          className="grid gap-1.5 rounded-lg border border-input bg-card p-4 text-left hover:bg-accent focus-visible:outline-2">
          <b className="text-base">{p === 'shopify' ? 'Shopify' : 'WooCommerce'}</b>
          <span className="text-sm text-muted-foreground">{p === 'shopify' ? 'Products, customers, past orders' : 'Products, customers'}</span>
        </button>
      ))}
    </div>
  )

  if (step.at === 'files') {
    const exports = EXPORTS[step.platform]
    const ready = items.filter((i) => i.kind)
    return (
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Section title={`${n(ready.length)} of ${exports.length} files`} action={<Button onClick={() => void check(step.platform)} disabled={!ready.length || busy} busy={busy}>Check {n(ready.length)} {ready.length === 1 ? 'file' : 'files'}</Button>}>
          <ul className="divide-y divide-line-soft">
            {exports.map((e) => { const it = items.find((i) => i.kind === e.kind); return (
              <li key={e.kind} className="flex items-center gap-3 py-2.5 text-sm">
                <Badge tone={it ? 'ok' : 'neutral'}>{it ? 'Added' : 'Optional'}</Badge>
                <span className="min-w-0 flex-1"><b>{KIND_WORDS[e.kind]}</b>{it ? <span className="block font-num text-small text-muted-foreground [overflow-wrap:anywhere]">{it.name} · {n(it.sheet.rows.length)} rows</span> : null}</span>
                {it ? <Button variant="ghost" size="sm" aria-label={`Remove ${it.name}`} onClick={() => setItems((xs) => xs.filter((x) => x !== it))}>Remove</Button> : null}
              </li>) })}
            {items.filter((i) => !i.kind).map((it) => (
              <li key={it.hash} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <Badge tone="danger">Not recognised</Badge>
                <span className="min-w-0 flex-1 font-num [overflow-wrap:anywhere]">{it.name}</span>
                <label className="sr-only" htmlFor={`kind-${it.hash}`}>What is {it.name}?</label>
                <select id={`kind-${it.hash}`} className={`${FIELD} w-auto`} defaultValue=""
                  onChange={(ev) => { const k = ev.target.value as FileKind; setItems((xs) => xs.filter((x) => x.kind !== k).map((x) => (x === it ? { ...x, kind: k } : x))) }}>
                  <option value="" disabled>It is…</option>{ORDER.filter((k) => step.platform === 'shopify' || k !== 'past_orders').map((k) => <option key={k} value={k}>{KIND_WORDS[k]}</option>)}
                </select>
                <Button variant="ghost" size="sm" aria-label={`Remove ${it.name}`} onClick={() => setItems((xs) => xs.filter((x) => x !== it))}>Remove</Button>
              </li>
            ))}
          </ul>
          <DropZone noun="export files" accept=".csv,.xlsx" hint={reading ? `Reading ${reading}` : 'CSV or Excel · nothing is sent until you import'} multiple onFiles={(f) => void add(f)} />
        </Section>
        <Section title={`Get them from ${step.platform === 'shopify' ? 'Shopify' : 'WooCommerce'}`}>
          <ul className="divide-y divide-line-soft">
            {exports.map((e) => (
              <li key={e.kind} className="flex items-center gap-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1">{e.path}{e.emailed ? <> <Badge tone="neutral">{e.emailed}</Badge></> : null}</span>
                <a href={ADMIN[step.platform]} target="_blank" rel="noreferrer" aria-label={`Open ${step.platform === 'shopify' ? 'Shopify' : 'WordPress'} (opens in a new tab)`} className="text-sm font-medium underline underline-offset-2">Open</a>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    )
  }

  if (step.at === 'check') {
    const fix = step.plans.reduce((t, p) => t + p.fix.length, 0)
    const total = step.plans.filter((p) => p.on).reduce((t, p) => t + p.count, 0)
    return (
      <div className="space-y-4">
        <div role="group" aria-label="What will arrive" className="grid gap-2.5 sm:grid-cols-3">
          {step.plans.map((p, i) => (
            <Section key={p.item.kind} className="grid content-start gap-1 space-y-0 px-3.5 py-3 md:px-3.5 md:py-3">
              <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={p.on} onChange={(e) => setStep({ ...step, plans: step.plans.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)) })} />{KIND_WORDS[p.item.kind]}</label>
              <span className="font-num text-2xl font-semibold tabular-nums">{n(p.count)}</span>
              <span className="text-xs text-muted-foreground">{p.item.kind === 'products' ? `new, as drafts${p.extra?.inShop ? ` · ${n(p.extra.inShop)} already in your store` : ''}` : p.item.kind === 'customers' ? 'with an Indian mobile number' : `from the last two years${p.extra?.older ? ` · ${n(p.extra.older)} older left out` : ''}`}</span>
              {p.fix.length ? <span className="text-xs text-warn-text">{n(p.fix.length)} to fix</span> : null}
            </Section>
          ))}
        </div>
        {fix ? <Section title={`${n(fix)} to fix`} action={<Button variant="secondary" size="sm" onClick={() => downloadFixes(step.plans)}>Download rows to fix</Button>}>
          <ul className="divide-y divide-line-soft text-sm">{step.plans.flatMap((p) => p.fix.slice(0, 5).map((f) => <li key={`${p.item.kind}${f.row}${f.column}`} className="py-2">{KIND_WORDS[p.item.kind]} · row <span className="font-num">{f.row}</span> · {f.column} · {f.message}</li>))}</ul>
        </Section> : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => { setItems([]); setStep({ at: 'start' }) }}>Keep my store as it is</Button>
          <Button onClick={() => void run(step.plans)} disabled={!total || busy} busy={busy}>Import everything</Button>
        </div>
      </div>
    )
  }

  if (step.at === 'run') return (
    <Section title={step.error ? 'Import paused' : 'Importing'}>
      <ul className="space-y-3" role="status">
        {step.plans.filter((p) => p.on && p.count > 0).map((p) => { const g = step.progress[p.item.kind]; return (
          <li key={p.item.kind} className="grid gap-1.5 text-sm">
            <span><b>{KIND_WORDS[p.item.kind]}</b> <span className="font-num text-muted-foreground">{g ? `${n(g.added)} added` : 'Waiting'}</span></span>
            <Bar done={g?.done ?? 0} total={g?.total ?? 1} label={`${KIND_WORDS[p.item.kind]} imported`} />
          </li>) })}
      </ul>
      {step.error ? <div className="flex flex-wrap items-center gap-2"><span className="text-sm text-danger-text">{step.error}</span><Button onClick={() => void run(step.plans)} disabled={busy}>Try again</Button></div> : null}
    </Section>
  )

  return (
    <div className="space-y-4">
      <p className="font-num text-sm text-muted-foreground">{n(step.added.products)} products · {n(step.added.customers)} customers · {n(step.added.past_orders)} past orders</p>
      <Section title="Next">
        <ul className="divide-y divide-line-soft text-sm">
          {step.added.products ? <li className="flex items-center justify-between gap-3 py-2.5"><b>Review and publish the drafts</b><a className="font-medium underline underline-offset-2" href="/console/products?status=draft">Open drafts</a></li> : null}
          {step.added.customers || step.added.past_orders ? <li className="flex items-center justify-between gap-3 py-2.5"><b>See the customers</b><a className="font-medium underline underline-offset-2" href="/console/customers">Open customers</a></li> : null}
          {step.fix ? <li className="flex items-center justify-between gap-3 py-2.5"><b>{n(step.fix)} rows to fix</b><span className="text-muted-foreground">In the file you downloaded</span></li> : null}
        </ul>
      </Section>
      <Button variant="ghost" onClick={() => void undo(step.runId)} disabled={busy}>Undo this import</Button>
    </div>
  )
}
