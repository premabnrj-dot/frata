'use client'

import { InfoTip } from '@/components/ui/info-tip'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import type { ShopFacts } from '@/components/shop-preview/previews'
import { FACT_LABEL, POLICY_PAGES, policyState, renderPolicy, type PolicyPage } from '@/domains/policies/render'
import { formatInr } from '@/lib/format'
import { paise } from '@/domains/money/paise'
import { savePolicyText } from '../actions'
import { Section } from '@/components/layout/section'
import { OWNER_ONLY_WORDS } from '@/domains/settings/owner-only'

const inr = (p: number) => formatInr(paise(p))
// The page's words as the text an owner starts from: a heading as "# Heading" (ownSections reads it back, S5a·3).
const asText = (page: PolicyPage, f: ShopFacts) =>
  renderPolicy(page, f, inr).flatMap((s) => [...(s.heading ? [`# ${s.heading}`] : []),
    ...s.paragraphs.map((para) => para.map((p) => ('text' in p ? p.text : p.value ?? `[${FACT_LABEL[p.fact]}]`)).join(''))]).join('\n\n')

/**
 * The five pages: each follows the settings until the merchant rewrites it,
 * and says which it is. Rewriting is its own save (it is not part of the
 * section's fields); "Follow my settings again" removes the rewrite.
 */
export function PolicyPages({ facts, overrides, selected, onSelect, pagesDirty, locked = false }: {
  facts: ShopFacts
  overrides: Record<string, string>
  selected: PolicyPage
  onSelect: (p: PolicyPage) => void
  pagesDirty: boolean
  /** PP1: only the owner or a Manager changes them now. The pages keep their chips and still pick the preview; Rewrite,
   *  Edit and Follow my settings again are gone (owner decision 5). */
  locked?: boolean
}) {
  const router = useRouter()
  const [editing, setEditing] = useState<PolicyPage | null>(null)
  const [text, setText] = useState('')
  const toast = useToast()
  const [pending, start] = useTransition()

  const save = (page: PolicyPage, body: string | null) => start(async () => {
    const r = await savePolicyText(page, body)
    // A refusal is a toast: "Follow my settings again" has no editor open to hold a line (§ Feedback 1). One opened
    // before handover is refused in the owner-only words, with Reload (PP1 screen 6); what was typed stays until then.
    if (!r.ok) { toast.error(r.error, r.locked ? { sub: OWNER_ONLY_WORDS.nothingChanged, action: { label: 'Reload', run: () => window.location.reload() } } : undefined); return }
    setEditing(null); router.refresh()
  })

  return (
    <Section flush>
      <div className="space-y-1 p-4">
        <h2 className="flex items-center text-section font-semibold">Your five pages<InfoTip about="your five pages">Written from your settings, and kept in step with them. Rewrite a page to use your own words. It then stops following your settings.</InfoTip></h2>
        {!locked && <p className="text-sm text-muted-foreground">These pages are a starting point. Have a lawyer read them once.</p>}
      </div>
      {POLICY_PAGES.map(([k, label]) => {
        const { own: isOwn, gaps, ekcodeMissing } = policyState(k, facts, overrides[k], inr)
        const own = isOwn ? overrides[k] : undefined
        return (
          <div key={k} className={`border-t border-border px-4 py-3 ${selected === k ? 'bg-accent/50' : ''}`}>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="font-medium hover:underline" onClick={() => onSelect(k)}>{label}</button>
              <Badge tone={own ? 'info' : gaps.length ? 'warn' : 'ok'}>{own ? 'Your own words' : gaps.length ? 'Missing details' : 'From your settings'}</Badge>
              <span className="flex-1" />
              {editing !== k && !locked && (
                <button type="button" className="inline-flex min-h-6 items-center text-sm underline" disabled={pagesDirty}
                  title={pagesDirty ? 'Save or discard your other changes first' : undefined}
                  onClick={() => { onSelect(k); setEditing(k); setText(own ?? asText(k, facts)) }}>
                  {own ? 'Edit' : 'Rewrite'}
                </button>
              )}
            </div>
            {gaps.length > 0 && <p className="mt-1 text-xs text-warn-text">Needs: {gaps.join(', ')}</p>}
            {ekcodeMissing && <p className="mt-1 text-xs text-warn-text">Add a line saying your checkout offers EkCode.</p>}
            {own && editing !== k && !locked && (
              <button type="button" className="inline-flex min-h-6 items-center mt-1 text-xs text-muted-foreground underline" disabled={pending} onClick={() => save(k, null)}>Follow my settings again</button>
            )}
            {editing === k && (
              <div className="mt-2 space-y-2">
                <label htmlFor={`pol-${k}`} className="sr-only">{label}</label>
                <textarea id={`pol-${k}`} rows={8} value={text} maxLength={20000} onChange={(e) => setText(e.target.value)}
                  className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm leading-relaxed" />
                <p className="text-xs text-muted-foreground">Leave a blank line between paragraphs. This page will no longer change when your settings do.</p>
                <div className="flex gap-2">
                  <Button type="button" variant="secondary" onClick={() => setEditing(null)} disabled={pending}>Keep the page as it was</Button>
                  <Button type="button" onClick={() => save(k, text)} disabled={pending || !text.trim()}>{pending ? 'Saving…' : 'Save this page'}</Button>
                </div>
              </div>
            )}
          </div>
        )
      })}
    </Section>
  )
}
