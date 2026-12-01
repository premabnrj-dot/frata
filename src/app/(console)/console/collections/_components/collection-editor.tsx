'use client'

import dynamic from 'next/dynamic'
import { useEffect, useRef, useState, useTransition } from 'react'
import { RemoveButton } from '@/components/ui/remove-button'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { LeaveDialog, SaveBar, useLeaveGuard } from '@/components/ui/unsaved'
import { FieldError, fieldProps, useErrorSummary } from '@/components/ui/field-error'
import { useToast } from '@/components/ui/toast'
import type { Rule } from '@/domains/catalogue/collection-rules'
import { MAX_RULES } from '@/domains/catalogue/collection-rules'
import { type Row, ruleErrors, toRules } from './rule-rows'
import { handleFor } from '@/domains/catalogue/variants'
import { CategoryPicker } from '../../products/_components/organise-card'
import { collectionSeo } from '@/domains/seo/defaults'
import { deleteCollection, previewRules, saveCollection } from '../actions'
import { Section } from '@/components/layout/section'
import { PageHeader } from '@/components/layout/page-header'
import { Icon } from '@/components/icons/icon'
import { FIELD } from '@/components/ui/field'
import { settle } from '@/lib/settle'

// Search and sharing is a folded card: it loads after the first paint (speed plan 1·10, a page 0.2 kB from its limit).
const SeoPanel = dynamic(() => import('../../products/_components/seo-panel').then((m) => m.SeoPanel))

export type EditorCollection = { id: string | null; title: string; handle: string; description: string; seoTitle: string; seoDescription: string; kind: 'manual' | 'auto'; matchAll: boolean; rules: Row[]; sort: string; productIds: string[] }
export type ProductPick = { id: string; title: string; status: string }
export type AttrOption = { handle: string; value: string; label: string }

const FIELDS: [Rule['field'], string][] = [['category', 'Category is'], ['attribute', 'Detail is'], ['colour_family', 'Colour family is'], ['price_below', 'Price is below ₹'], ['price_at_least', 'Price is at least ₹'], ['in_stock', 'Can be bought now'], ['tag', 'Tag is']]
const SORTS: [string, string][] = [['newest', 'Newest first'], ['price_low', 'Price, low to high'], ['price_high', 'Price, high to low'], ['title', 'Name, A to Z'], ['manual', 'The order you pick']]

/** A collection: name and address, then hand-picked products or rules with a live count. */
export function CollectionEditor({ initial, products, families, attrOptions, share, shop }: { initial: EditorCollection; products: ProductPick[]; families: { id: string; name: string }[]; attrOptions: AttrOption[]; share?: React.ReactNode; shop: { name: string; address: string } }) {
  const router = useRouter()
  const [saved, setSaved] = useState(initial)
  const [d, setD] = useState(initial)
  const toast = useToast()
  // Mistakes at their fields (keys "title", "handle", "rules", "rule:<row>" …), one summary toast (§ Feedback 3); a
  // failed save or delete is an error toast, a save an ok one (§ Feedback 1, 2).
  const root = useRef<HTMLDivElement>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [attempt, setAttempt] = useState(0)
  const [refusal, setRefusal] = useState<string | undefined>(undefined)
  useErrorSummary(errors, { attempt, scope: root, sub: refusal })
  const fix = (...keys: string[]) => setErrors((e) => (keys.some((k) => k in e) ? Object.fromEntries(Object.entries(e).filter(([k]) => !keys.includes(k))) : e))
  const [pending, start] = useTransition()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [q, setQ] = useState('')
  const [preview, setPreview] = useState<{ count: number; sample: string[] } | null>(null)
  const dirty = JSON.stringify(d) !== JSON.stringify(saved)
  const guard = useLeaveGuard(dirty && !!initial.id)
  const set = (patch: Partial<EditorCollection>) => { setD((x) => ({ ...x, ...patch })); fix(...Object.keys(patch)) }
  const setRow = (i: number, patch: Partial<Row>) => { fix(`rule:${i}`); set({ rules: d.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) }) }
  const mark = (name: string) => fieldProps(name, errors[name])

  // Live count for rules (debounced; the newest answer wins).
  const seq = useRef(0)
  const ruleKey = JSON.stringify([toRules(d.rules), d.matchAll])
  useEffect(() => {
    if (d.kind !== 'auto') return
    const n = ++seq.current
    const t = setTimeout(async () => { const r = await previewRules(toRules(d.rules), d.matchAll); if (n === seq.current) setPreview(r) }, 250)
    return () => clearTimeout(t)
  }, [ruleKey, d.kind]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => start(async () => {
    const bad = ruleErrors(d.rules)
    if (Object.keys(bad).length) { setRefusal(undefined); setErrors(bad); setAttempt((a) => a + 1); return }
    const r = await saveCollection(d.id, { ...d, rules: toRules(d.rules) })
    if (!r.ok) {
      const marked = r.errors ?? {}
      if (!Object.keys(marked).length) { setErrors({}); toast.error(r.error); return }
      // The summary says the count; a refusal beyond "fix these" is its second line.
      setRefusal(r.error === 'Some fields need a look before saving.' ? undefined : r.error)
      setErrors(marked); setAttempt((a) => a + 1); return
    }
    setSaved(d); setErrors({}); toast.ok('Saved.')
    if (!d.id || r.handle !== initial.handle) router.replace(`/console/collections/${r.handle}`)
    else settle(router)
  })
  const remove = () => start(async () => {
    const r = await deleteCollection(d.id!)
    if (!r.ok) return toast.error(r.error)
    setSaved(d); router.replace('/console/collections')
  })

  const picked = d.productIds.map((id) => products.find((p) => p.id === id)).filter((p): p is ProductPick => !!p)
  const found = q.trim() ? products.filter((p) => !d.productIds.includes(p.id) && p.title.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : []
  const field = `${FIELD} w-full`

  return (
    <div ref={root} className="max-w-3xl">
      {dirty && initial.id && <SaveBar pending={pending} onSave={save} onDiscard={() => { setD(saved); setErrors({}) }} />}
      <PageHeader title={initial.id ? saved.title : 'New collection'} back={{ href: '/console/collections', label: 'Collections' }} actions={share} />
      <div className="mt-4 space-y-4">
        <Section>
          <div className="space-y-1"><label htmlFor="c-title" className="block text-sm font-medium">Name</label>
            <input id="c-title" value={d.title} maxLength={80} placeholder="Festive edit" {...mark('title')} onChange={(e) => set({ title: e.target.value })} className={field} />
            <FieldError name="title" message={errors.title} /></div>
          <div className="space-y-1"><label htmlFor="c-handle" className="block text-sm font-medium">Address</label>
            <div className={`flex items-center rounded-md border bg-card text-sm ${errors.handle ? 'border-danger-text' : 'border-input'} focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring`}><span className="pl-3 font-mono text-xs text-muted-foreground">…/collections/</span>
              <input id="c-handle" value={d.handle} maxLength={80} placeholder={handleFor(d.title) || 'festive-edit'} {...mark('handle')} onChange={(e) => set({ handle: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} className="h-11 md:h-9 min-w-0 flex-1 bg-transparent pr-3 font-mono text-sm outline-none" /></div>
            {errors.handle ? <FieldError name="handle" message={errors.handle} />
              : initial.id && d.handle && d.handle !== initial.handle ? <p className="text-xs text-muted-foreground">The old address will send shoppers here.</p> : null}</div>
          <div className="space-y-1"><label htmlFor="c-desc" className="block text-sm font-medium">Description <span className="font-normal text-muted-foreground">(optional, shown at the top of its page)</span></label>
            <textarea id="c-desc" rows={2} maxLength={2000} value={d.description} onChange={(e) => set({ description: e.target.value })} {...mark('description')} className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm aria-invalid:border-danger-text" />
            <FieldError name="description" message={errors.description} /></div>
        </Section>

        <Section>
          <fieldset className="space-y-1.5"><legend className="text-sm font-medium">How products get in</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {([['manual', 'You pick them', 'Add products one by one, in the order you want.'], ['auto', 'Rules fill it', 'Products that match join and leave by themselves.']] as const).map(([k, l, s]) => (
                <label key={k} className={`flex cursor-pointer gap-2 rounded-md border p-2 text-sm ${d.kind === k ? 'border-ring bg-accent' : 'border-border'}`}>
                  <input type="radio" name="kind" checked={d.kind === k} onChange={() => set({ kind: k, sort: k === 'auto' && d.sort === 'manual' ? 'newest' : d.sort })} className="mt-0.5" />
                  <span><span className="font-medium">{l}</span><span className="block text-xs text-muted-foreground">{s}</span></span>
                </label>
              ))}
            </div>
          </fieldset>

          {d.kind === 'manual' ? (
            <div className="space-y-2">
              <label htmlFor="c-find" className="block text-sm font-medium">Add products</label>
              <input id="c-find" value={q} placeholder="Search your products" onChange={(e) => setQ(e.target.value)} className={field} />
              {found.length > 0 && <ul className="divide-y divide-border rounded-md border border-border">{found.map((p) => <li key={p.id}><button type="button" className="w-full px-3 py-1.5 text-left text-sm hover:bg-accent" onClick={() => { set({ productIds: [...d.productIds, p.id] }); setQ('') }}>+ {p.title}</button></li>)}</ul>}
              {picked.length === 0 ? <p className="text-sm text-muted-foreground">No products yet.</p> : (
                <ol className="divide-y divide-border rounded-md border border-border">
                  {picked.map((p, i) => (
                    <li key={p.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                      <span className="w-6 font-num text-xs text-muted-foreground">{i + 1}</span><span className="min-w-0 flex-1 truncate">{p.title}</span>
                      <button type="button" aria-label={`Move ${p.title} up`} disabled={i === 0} className="px-1 disabled:opacity-30" onClick={() => { const a = [...d.productIds]; [a[i - 1], a[i]] = [a[i]!, a[i - 1]!]; set({ productIds: a }) }}>↑</button>
                      <button type="button" aria-label={`Move ${p.title} down`} disabled={i === picked.length - 1} className="px-1 disabled:opacity-30" onClick={() => { const a = [...d.productIds]; [a[i + 1], a[i]] = [a[i]!, a[i + 1]!]; set({ productIds: a }) }}>↓</button>
                      <RemoveButton label="Remove product" onClick={() => set({ productIds: d.productIds.filter((x) => x !== p.id) })} />
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-sm">Products must match
                <label className="sr-only" htmlFor="c-match">Match all or any</label>
                <select id="c-match" value={d.matchAll ? 'all' : 'any'} onChange={(e) => set({ matchAll: e.target.value === 'all' })} className="h-8 rounded-md border border-input bg-card px-1.5 text-sm"><option value="all">every rule</option><option value="any">any rule</option></select></div>
              <ul className="space-y-2">
                {d.rules.map((r, i) => (
                  <li key={i} className="flex flex-wrap items-start gap-2 rounded-md bg-muted/50 p-2">
                    <label className="sr-only" htmlFor={`r-f-${i}`}>Rule {i + 1}</label>
                    <select id={`r-f-${i}`} value={r.field} onChange={(e) => setRow(i, { field: e.target.value as Rule['field'], value: '', handle: undefined, label: undefined })} className="h-11 md:h-9 rounded-md border border-input bg-card px-1.5 text-sm">
                      {FIELDS.map(([f, l]) => <option key={f} value={f}>{l}</option>)}
                    </select>
                    <div className="min-w-48 flex-1">
                      {r.field === 'category' && <CategoryPicker bare label={`Category for rule ${i + 1}`} value={r.value ? { id: r.value, name: r.label ?? r.value, path: '', attributes: [] } : null} onChange={(c) => setRow(i, { value: c?.id ?? '', label: c?.name })} />}
                      {r.field === 'attribute' && (attrOptions.length ? (
                        <select aria-label={`Detail for rule ${i + 1}`} value={r.handle ? `${r.handle}|${r.value}` : ''} onChange={(e) => { const [h, v] = e.target.value.split('|'); setRow(i, { handle: h, value: v ?? '' }) }} className={field}>
                          <option value="">Choose…</option>{attrOptions.map((o) => <option key={`${o.handle}|${o.value}`} value={`${o.handle}|${o.value}`}>{o.label}</option>)}
                        </select>) : <p className="py-2 text-xs text-muted-foreground">Add details (fabric, occasion…) to products first.</p>)}
                      {r.field === 'colour_family' && <select aria-label={`Colour family for rule ${i + 1}`} value={r.value} onChange={(e) => setRow(i, { value: e.target.value })} className={field}><option value="">Choose…</option>{families.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>}
                      {(r.field === 'price_below' || r.field === 'price_at_least') && <input aria-label={`Price for rule ${i + 1}`} inputMode="decimal" value={r.value} placeholder="2000" {...mark(`rule:${i}`)} onChange={(e) => setRow(i, { value: e.target.value })} className={`${field} font-num`} />}
                      <FieldError name={`rule:${i}`} message={errors[`rule:${i}`]} />
                      {r.field === 'tag' && <input aria-label={`Tag for rule ${i + 1}`} value={r.value} maxLength={40} placeholder="Diwali 2026" onChange={(e) => setRow(i, { value: e.target.value })} className={field} />}
                      {r.field === 'in_stock' && <p className="py-2 text-xs text-muted-foreground">In stock, or taking pre-orders or made to order.</p>}
                    </div>
                    <button type="button" aria-label={`Remove rule ${i + 1}`} className="h-9 px-2 text-muted-foreground hover:text-foreground" onClick={() => { setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith('rule:')))); set({ rules: d.rules.filter((_, j) => j !== i) }) }}><Icon name="close" className="size-3.5" /></button>
                  </li>
                ))}
              </ul>
              {d.rules.length < MAX_RULES && <button type="button" {...mark('rules')} className="inline-flex min-h-6 items-center text-sm underline" onClick={() => set({ rules: [...d.rules, { field: 'category', value: '' }] })}>+ Add a rule</button>}
              <FieldError name="rules" message={errors.rules} />
              <p role="status" className="rounded-md bg-accent px-3 py-2 text-sm">{preview ? <><span className="font-num font-semibold">{preview.count}</span> product{preview.count === 1 ? '' : 's'} match now{preview.sample.length ? `: ${preview.sample.join(', ')}${preview.count > preview.sample.length ? '…' : ''}` : ''}</> : 'Counting…'}</p>
            </div>
          )}
          <div className="space-y-1"><label htmlFor="c-sort" className="block text-sm font-medium">Order in your store</label>
            <select id="c-sort" value={d.sort} onChange={(e) => set({ sort: e.target.value })} {...mark('sort')} className={field}>{SORTS.filter(([k]) => d.kind === 'manual' || k !== 'manual').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <FieldError name="sort" message={errors.sort} /></div>
        </Section>
        <SeoPanel folder="collections" handle={d.handle} seoTitle={d.seoTitle} onSeoTitle={(seoTitle) => set({ seoTitle })} seoDescription={d.seoDescription} onSeoDescription={(seoDescription) => set({ seoDescription })}
          defaults={{ ...collectionSeo({ ...d, title: d.title || 'Collection', seoTitle: '', seoDescription: '' }, shop.name), handle: handleFor(d.title) || 'collection' }} address={shop.address} cover={undefined} errors={errors} />
        {!initial.id && <Button disabled={pending} onClick={save}>Create collection</Button>}
        {initial.id && (
          <Section className="text-sm">
            {confirmDelete
              ? <div className="flex flex-wrap items-center gap-3"><span>Delete {saved.title}? Its products stay.</span><Button variant="secondary" className="after:hidden" /* undoes something: no thread (brand rule 37) */ disabled={pending} onClick={remove}>Delete collection</Button><button type="button" className="inline-flex min-h-6 items-center underline" onClick={() => setConfirmDelete(false)}>Keep it</button></div>
              : <button type="button" className="inline-flex min-h-6 items-center text-danger-text underline" onClick={() => setConfirmDelete(true)}>Delete this collection</button>}
          </Section>
        )}
      </div>
      <LeaveDialog open={!!guard.leaveTo} what={saved.title || 'this collection'} onStay={guard.stay} onLeave={() => guard.leave(() => setSaved(d))} />
    </div>
  )
}
