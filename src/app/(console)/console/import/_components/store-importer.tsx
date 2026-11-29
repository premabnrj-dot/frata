'use client'

import { useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { Check, ChevronLeft } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { Section } from '@/components/layout/section'
import { Badge } from '@/components/ui/badge'
import { Button, button } from '@/components/ui/button'
import { CardLink } from '@/components/layout/card-link'
import { DataTable, DataTableBody, DataTableHead, DataTableRow, Td } from '@/components/data/data-table'
import { Empty } from '@/components/ui/empty'
import { announce } from '@/components/shell/announce'
import { DropZone } from '@/components/ui/drop-zone'
import { FIELD } from '@/components/ui/field'
import { useToast } from '@/components/ui/toast'
import { matchColumns } from '@/domains/catalogue/import/fields'
import { compactMapping } from '@/domains/catalogue/import/limits'
import { fileChunks, type Checked } from '@/domains/catalogue/import/plan'
import { groupRows, type SheetRow } from '@/domains/catalogue/import/group'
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

type Item = { name: string; hash: string; sheet: Sheet; kind: FileKind | null; platform: Platform; count?: number }
type Kinded = Item & { kind: FileKind }
type Plan = { item: Kinded; on: boolean; count: number; fix: { row: number; column: string; message: string }[]; extra?: { inShop?: number; older?: number; leftOut?: number; cameBack?: number }; product?: { mapping: ReturnType<typeof matchColumns>; chunks: SheetRow[][]; checked: Checked } }
type Progress = Record<FileKind, { done: number; total: number; added: number } | undefined>
type Step = { at: 'start' } | { at: 'files'; platform: Platform } | { at: 'check'; platform: Platform; plans: Plan[] } | { at: 'run'; plans: Plan[]; progress: Progress; error?: string } | { at: 'done'; runId: string; added: Record<FileKind, number>; plans: Plan[] }

const KIND_WORDS: Record<FileKind, string> = { products: 'Products', customers: 'Customers', past_orders: 'Past orders' }
const ORDER = ['products', 'customers', 'past_orders'] as const
const MB = 1024 * 1024
const n = (x: number) => x.toLocaleString('en-IN')
const EXPORTS: Record<Platform, { kind: FileKind; path: string; emailed?: string }[]> = {
  shopify: [{ kind: 'products', path: 'Products › Export › All products' }, { kind: 'customers', path: 'Customers › Export › All customers', emailed: 'Emailed' }, { kind: 'past_orders', path: 'Orders › Export › All orders', emailed: 'Emailed' }],
  woocommerce: [{ kind: 'products', path: 'Products › Export' }, { kind: 'customers', path: 'Analytics › Customers › Download', emailed: 'Emailed when large' }],
}
const PLATFORM: Record<Platform, string> = { shopify: 'Shopify', woocommerce: 'WooCommerce' }
const ADMIN: Record<Platform, string> = { shopify: 'https://admin.shopify.com', woocommerce: 'https://wordpress.com/wp-admin' }

/** What a file holds, in its own units: products (by the importer's grouping), customers with a phone, orders by name. */
function countOf(it: Item): number {
  if (it.kind === 'products') return groupRows(matchColumns(it.sheet.headers, { costs: false }), it.sheet.rows).length
  if (!it.kind) return it.sheet.rows.length
  const c = compact(it as Kinded)
  if (it.kind === 'customers') return readCustomers(it.platform, c.headers, c.rows).customers.length
  const r = readPastOrders(c.headers, c.rows, new Date(0)) // clock-ok: a fixed day, so every order counts whatever its age
  return r.orders.length + r.older
}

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

export function StoreImporter({ costs, from }: { costs: boolean; from: Platform | null }) {
  const router = useRouter()
  const toast = useToast()
  const [step, setStep] = useState<Step>(from ? { at: 'files', platform: from } : { at: 'start' })
  const [items, setItems] = useState<Item[]>([])
  const [reading, setReading] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // What a run has finished, and its id: Try again continues from there, never from the first file.
  const sofar = useRef<{ runId: string | null; finished: Set<FileKind>; added: Record<FileKind, number> }>({ runId: null, finished: new Set(), added: { products: 0, customers: 0, past_orders: 0 } })

  async function add(files: FileList | File[]) {
    if (step.at !== 'files') return
    for (const file of Array.from(files)) {
      setReading(file.name)
      const picked = await readFile(file, () => {}, 25 * MB, 60_000)
      setReading(null)
      if (!picked.ok) { toast.error(picked.error); continue }
      if (items.some((i) => i.hash === picked.hash)) continue
      const rec = recognise(picked.sheet.headers)
      const it: Item = { name: picked.name, hash: picked.hash, sheet: picked.sheet, kind: rec?.kind ?? null, platform: rec?.platform ?? step.platform }
      it.count = countOf(it)
      setItems((xs) => [...xs.filter((x) => !(rec && x.kind === rec.kind)), it])
      announce(rec ? `Added ${KIND_WORDS[rec.kind]}, ${n(picked.sheet.rows.length)} rows.` : `Added ${picked.name}. Say what it is.`)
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
            if (!r.ok) { toast.error(`${r.error} Nothing was imported.`); return }
            checked.products.push(...r.products); checked.problems.push(...r.problems); seen = r.seen
          }
          plans.push({ item, on: true, count: checked.products.filter((p) => p.state === 'new').length, fix: checked.problems.map((p) => ({ row: p.row, column: p.column, message: p.message })),
            extra: { inShop: checked.products.filter((p) => p.state === 'in_shop').length, leftOut: checked.products.filter((p) => p.state === 'left_out').length }, product: { mapping, chunks, checked } })
        } else if (kind === 'customers') {
          const c = compact(item), r = readCustomers(item.platform, c.headers, c.rows)
          plans.push({ item, on: true, count: r.customers.length, fix: r.problems })
        } else {
          const c = compact(item), r = readPastOrders(c.headers, c.rows, new Date()) // clock-ok: a click handler (Check), never rendered
          plans.push({ item, on: true, count: r.orders.length, fix: r.problems, extra: { older: r.older, cameBack: r.orders.filter((o) => o.outcome === 'came_back').length } })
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
    const added = sofar.current.added
    let runId = sofar.current.runId
    const show = (error?: string) => { setStep({ at: 'run', plans, progress: { ...progress }, ...(error ? { error } : {}) }); if (error) toast.error(error) }
    setBusy(true); show()
    try {
      for (const p of on) {
        if (sofar.current.finished.has(p.item.kind)) continue
        if (p.product) {
          const { mapping, chunks, checked } = p.product
          const fresh = checked.products.filter((x) => x.state === 'new')
          const s = await startImport({ fileName: p.item.name, hash: p.item.hash, mapping, chunks: chunks.length, products: fresh.length, variants: fresh.reduce((t, x) => t + x.variants, 0) })
          if (!s.ok) return show(s.error)
          runId ??= s.jobId; sofar.current.runId = runId
          progress.products = { done: s.next, total: s.chunks, added: 0 }
          for (let i = s.next; i < s.chunks; i++) {
            const r = await importChunk({ jobId: s.jobId, n: i, rows: chunks[i] })
            if (!r.ok) return show(r.error)
            progress.products = { done: r.next, total: s.chunks, added: r.added }; added.products = r.added; show()
          }
          sofar.current.finished.add('products')
        } else {
          const c = compact(p.item)
          const keyAt = p.item.kind === 'past_orders' ? c.headers.findIndex((h) => h.trim().toLowerCase() === 'name') : null
          const chunks = packRows(c.rows, keyAt)
          const s = await startStoreFile({ kind: p.item.kind, platform: p.item.platform, fileName: p.item.name, hash: p.item.hash, headers: c.headers, chunks: chunks.length, planned: p.count, runId })
          if (!s.ok) return show(s.error)
          runId ??= s.jobId; sofar.current.runId = runId
          progress[p.item.kind] = { done: s.next, total: s.chunks, added: 0 }
          for (let i = s.next; i < s.chunks; i++) {
            const r = await storeFileChunk({ jobId: s.jobId, n: i, rows: chunks[i] })
            if (!r.ok) return show(r.error)
            progress[p.item.kind] = { done: r.next, total: s.chunks, added: r.added }; added[p.item.kind] = r.added; show()
          }
          sofar.current.finished.add(p.item.kind)
        }
      }
      if (runId) { setStep({ at: 'done', runId, added, plans }); announce('Import finished.') }
      router.refresh()
    } finally { setBusy(false) }
  }

  async function undo(runId: string) {
    setBusy(true)
    const r = await undoStoreRun(runId)
    setBusy(false)
    if (!r.ok) return toast.error(r.error)
    toast.ok(`Import undone. Removed ${n(r.products.deleted)} drafts, ${n(r.customers.deleted)} customers and ${n(r.pastOrders)} past orders.`)
    setItems([]); router.push('/console/import')
  }

  const head = (o: { title: string; back?: ReactNode; meta?: ReactNode; actions?: ReactNode }) => (
    <header className="space-y-1.5">
      {o.back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5"><h1 className="text-title font-semibold">{o.title}</h1>{o.meta ? <p className="text-small text-muted-foreground">{o.meta}</p> : null}</div>
        {o.actions ? <div className="flex flex-wrap gap-2">{o.actions}</div> : null}
      </div>
    </header>
  )
  const backLink = (href: string, label: string) => <Link href={href} className="inline-flex min-h-6 items-center gap-1 text-label font-medium text-muted-foreground hover:text-foreground"><ChevronLeft aria-hidden="true" className="size-4" />{label}</Link>
  const backButton = (label: string, to: () => void) => <button type="button" onClick={to} className="inline-flex min-h-6 items-center gap-1 text-label font-medium text-muted-foreground hover:text-foreground"><ChevronLeft aria-hidden="true" className="size-4" />{label}</button>

  if (step.at === 'start') return (
    <div className="space-y-4">
      {head({ title: 'Bring your store', back: backLink('/console', 'Home') })}
      <div className="grid gap-3 sm:grid-cols-2">
        {(['shopify', 'woocommerce'] as const).map((p) => (
          <CardLink key={p} href={`/console/import?from=${p}`} className="grid min-h-24 gap-1.5 p-4">
            <span className="text-section font-semibold">{PLATFORM[p]}</span>
            <span className="text-small text-muted-foreground">{p === 'shopify' ? 'Products, customers, orders' : 'Products, customers'}</span>
          </CardLink>
        ))}
      </div>
      <Link href="/console/products/import" className="inline-flex min-h-6 items-center text-sm font-medium underline underline-offset-2">A spreadsheet instead → Import products</Link>
    </div>
  )

  if (step.at === 'files') {
    const exports = EXPORTS[step.platform]
    const ready = items.filter((i) => i.kind)
    const counted = (it: Item) => { const c = it.count ?? it.sheet.rows.length; return `${n(c)} ${it.kind === 'customers' ? (c === 1 ? 'customer' : 'customers') : it.kind === 'past_orders' ? (c === 1 ? 'order' : 'orders') : c === 1 ? 'product' : 'products'}` }
    return (
      <div className="space-y-4">
        {head({ title: `Your ${PLATFORM[step.platform]} files`, back: backLink('/console/import', 'Bring your store'), meta: 'Nothing is sent until you import',
          actions: <Button onClick={() => void check(step.platform)} disabled={!ready.length || busy || !!reading || items.some((i) => !i.kind)} busy={busy}>Check {n(ready.length)} {ready.length === 1 ? 'file' : 'files'}</Button> })}
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Section title={`${n(ready.length)} of ${exports.length} files`} action={ready.length && !items.some((i) => !i.kind) ? <Badge tone="ok">Ready</Badge> : undefined}>
            <ul className="divide-y divide-line-soft">
              {exports.map((e) => { const it = items.find((i) => i.kind === e.kind); return (
                <li key={e.kind} className="flex items-center gap-3 py-2.5 text-sm">
                  <Tick state={it ? 'ok' : 'wait'} label={it ? 'Added' : 'Not added'} />
                  <span className="min-w-0 flex-1"><b>{e.kind === 'past_orders' ? 'Orders' : KIND_WORDS[e.kind]}</b><span className="block font-num text-small text-muted-foreground [overflow-wrap:anywhere]">{it ? `${it.name} · ${counted(it)}` : 'Optional'}</span></span>
                  {it ? <Button variant="ghost" size="sm" onClick={() => setItems((xs) => xs.filter((x) => x !== it))}>Remove<span className="sr-only"> {it.name}</span></Button> : null}
                </li>) })}
              {items.filter((i) => !i.kind).map((it) => (
                <li key={it.hash} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                  <Tick state="bad" label="Not recognised" />
                  <span className="min-w-0 flex-1"><b>We can’t tell what this file is</b><span className="block font-num text-small text-muted-foreground [overflow-wrap:anywhere]">{it.name}</span></span>
                  <label className="sr-only" htmlFor={`kind-${it.hash}`}>What is {it.name}?</label>
                  <select id={`kind-${it.hash}`} className={`${FIELD} w-auto`} defaultValue=""
                    onChange={(ev) => { const k = ev.target.value as FileKind; setItems((xs) => xs.filter((x) => x.kind !== k).map((x) => { if (x !== it) return x; const y: Item = { ...x, kind: k }; y.count = countOf(y); return y })) }}>
                    <option value="" disabled>It is…</option>{ORDER.filter((k) => step.platform === 'shopify' || k !== 'past_orders').map((k) => <option key={k} value={k}>{KIND_WORDS[k]}</option>)}
                  </select>
                  <Button variant="ghost" size="sm" onClick={() => setItems((xs) => xs.filter((x) => x !== it))}>Remove<span className="sr-only"> {it.name}</span></Button>
                </li>
              ))}
            </ul>
            <div aria-busy={!!reading}><DropZone noun="more files" accept=".csv,.xlsx" hint={reading ? `Reading ${reading}` : 'CSV or Excel'} multiple onFiles={(f) => { if (!reading) void add(f) }} /></div>
          </Section>
          <Section title={`Get them from ${PLATFORM[step.platform]}`}>
            <ul className="divide-y divide-line-soft">
              {exports.map((e) => (
                <li key={e.kind} className="flex items-center gap-3 py-2.5 text-sm">
                  <Tick state={items.some((i) => i.kind === e.kind) ? 'ok' : 'wait'} label={items.some((i) => i.kind === e.kind) ? 'Added' : 'Not added'} />
                  <span className="min-w-0 flex-1">{e.path}{e.emailed ? <> <Badge tone="neutral">{e.emailed}</Badge></> : null}</span>
                  <a href={ADMIN[step.platform]} target="_blank" rel="noreferrer" className={button({ variant: 'secondary', size: 'sm' })}>Open {step.platform === 'shopify' ? 'Shopify' : 'WordPress'}<span className="sr-only"> (opens in a new tab)</span></a>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    )
  }

  if (step.at === 'check') {
    const fix = step.plans.reduce((t, p) => t + p.fix.length, 0)
    const total = step.plans.filter((p) => p.on).reduce((t, p) => t + p.count, 0)
    const fixRows = step.plans.flatMap((p) => p.fix.map((f) => ({ kind: p.item.kind, ...f })))
    const toFiles = backButton('Files', () => setStep({ at: 'files', platform: step.platform }))
    if (!step.plans.some((p) => p.count > 0)) return (
      <div className="space-y-4">
        {head({ title: 'Check before importing', back: toFiles, actions: <Link href="/console" className={button({ variant: 'primary' })}>Back to Home</Link> })}
        <Empty title="Everything in these files is already in your store" />
      </div>
    )
    const lines = (p: Plan): [string, string][] => p.item.kind === 'products'
      ? [['New, as drafts', n(p.count)], ['Already in your store', n(p.extra?.inShop ?? 0)], ['Left out until fixed', n(p.extra?.leftOut ?? 0)]]
      : p.item.kind === 'customers' ? [['New', n(p.count)], ['No Indian mobile', n(p.fix.length)], ['Marketing consent', 'Asked again']]
        : [['Last two years', n(p.count)], ['Parcels that came back', n(p.extra?.cameBack ?? 0)], ['Older, left out', n(p.extra?.older ?? 0)]]
    return (
      <div className="space-y-4">
        {head({ title: 'Check before importing', back: toFiles, meta: 'Products arrive as drafts',
          actions: <><Button variant="secondary" onClick={() => { setItems([]); router.push('/console/import') }}>Keep my store as it is</Button><Button onClick={() => void run(step.plans)} disabled={!total || busy} busy={busy}>Import everything</Button></> })}
        <div role="group" aria-label="What will arrive" className="grid gap-2.5 sm:grid-cols-3">
          {step.plans.map((p, i) => (
            <Section key={p.item.kind}>
              <div className="flex items-center justify-between gap-2">
                <label className="flex min-h-6 items-center gap-2 text-sm font-semibold"><input type="checkbox" className="size-5" disabled={!p.count} checked={p.on && p.count > 0} onChange={(e) => setStep({ ...step, plans: step.plans.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)) })} />{KIND_WORDS[p.item.kind]}</label>
                {p.item.kind === 'past_orders' ? <Badge tone="neutral">History</Badge> : p.fix.length ? <Badge tone="warn">{n(p.fix.length)} to fix</Badge> : null}
              </div>
              <span className="font-num text-title font-semibold">{n(p.count)}</span>
              <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-small">{lines(p).map(([k, v]) => <><dt key={`${k}t`} className="text-muted-foreground">{k}</dt><dd key={`${k}d`} className="text-right font-num">{v}</dd></>)}</dl>
            </Section>
          ))}
        </div>
        {fix ? <Section title={`${n(fix)} to fix`} action={<Button variant="secondary" size="sm" onClick={() => downloadFixes(step.plans)}>Download rows to fix</Button>}>
          <DataTable label="Rows to fix">
            <DataTableHead><th>File</th><th>Row</th><th>Column</th><th>What to fix</th></DataTableHead>
            <DataTableBody>
              {fixRows.slice(0, 3).map((f) => <DataTableRow key={`${f.kind}${f.row}${f.column}`}><Td cell="a">{KIND_WORDS[f.kind]}</Td><Td cell="b" className="font-num">{f.row}</Td><Td cell="c">{f.column}</Td><Td cell="full">{f.message}</Td></DataTableRow>)}
              {fixRows.length > 3 ? <DataTableRow><Td cell="full" colSpan={4} className="text-small text-muted-foreground">{n(fixRows.length - 3)} more in the file</Td></DataTableRow> : null}
            </DataTableBody>
          </DataTable>
        </Section> : null}
      </div>
    )
  }

  if (step.at === 'run') return (
    <div className="space-y-4">
      {head({ title: step.error ? 'Import paused' : 'Importing', meta: step.error ? 'What was added stays' : 'Keep this page open until it finishes' })}
      <Section>
        <ul className="space-y-3">
          {step.plans.filter((p) => p.on && p.count > 0).map((p) => { const g = step.progress[p.item.kind]; const done = !!g && g.done >= g.total; return (
            <li key={p.item.kind} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 text-sm">
              <Tick state={done ? 'ok' : 'wait'} label={done ? 'Done' : 'Waiting'} />
              <span><b>{KIND_WORDS[p.item.kind]}</b> <span className="font-num text-muted-foreground">{g ? `${n(g.added)} of ${n(p.count)}` : 'Waiting'}</span></span>
              <span />
              <Bar done={g?.done ?? 0} total={g?.total ?? 1} label={`${KIND_WORDS[p.item.kind]} imported`} />
            </li>) })}
        </ul>
        {step.error ? <div className="flex flex-wrap items-center gap-2"><Button onClick={() => void run(step.plans)} disabled={busy}>Try again</Button></div> : null}
      </Section>
    </div>
  )

  const fixCount = step.plans.filter((p) => p.on).reduce((t, p) => t + p.fix.length, 0)
  return (
    <div className="space-y-4">
      {head({ title: 'Your store is here', meta: <span className="font-num">{n(step.added.products)} products · {n(step.added.customers)} customers · {n(step.added.past_orders)} past orders</span>,
        actions: <Button variant="ghost" onClick={() => void undo(step.runId)} disabled={busy}>Undo this import</Button> })}
      <Section title="Next">
        <ul className="divide-y divide-line-soft text-sm">
          {step.added.products ? <li className="flex items-center justify-between gap-3 py-2.5"><b>Publish {n(step.added.products)} {step.added.products === 1 ? 'draft' : 'drafts'}</b><Link href="/console/products?status=draft" className={button({ variant: 'primary', size: 'sm' })}>Review and publish</Link></li> : null}
          {fixCount ? <li className="flex items-center justify-between gap-3 py-2.5"><b>{n(fixCount)} {fixCount === 1 ? 'row' : 'rows'} to fix</b><Button variant="secondary" size="sm" onClick={() => downloadFixes(step.plans)}>Download</Button></li> : null}
        </ul>
      </Section>
    </div>
  )
}

/** A file's state as the mockup draws it: a green tick, a dashed ring, a red mark. */
function Tick({ state, label }: { state: 'ok' | 'wait' | 'bad'; label: string }) {
  return (
    <span role="img" aria-label={label} className={`inline-grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold ${state === 'ok' ? 'bg-ok text-ok-text' : state === 'bad' ? 'bg-danger text-danger-text' : 'border border-dashed border-input'}`}>
      {state === 'ok' ? <Check aria-hidden="true" className="size-3.5" /> : state === 'bad' ? '!' : null}
    </span>
  )
}
