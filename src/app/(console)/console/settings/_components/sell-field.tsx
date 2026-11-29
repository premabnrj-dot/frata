'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/components/ui/toast'
import type { Tile } from '@/domains/catalogue/packs'
import { OWNER_ONLY_WORDS } from '@/domains/settings/owner-only'
import { saveSection } from '../actions'

/** The words the block adds (the approved mockup's, 2026-11-29 § What you sell). */
export const SELL_WORDS = {
  title: 'What you sell',
  save: 'Save what you sell',
  none: 'None chosen. We set up your store for clothing.',
  inUse: (n: number, label: string) => `${n} ${n === 1 ? 'product uses' : 'products use'} ${label}’s size charts. They keep them.`,
  saved: 'Saved. Your store shows it now.',
} as const

/**
 * Settings › Store details' "What you sell" (C1b·4, mockup 2026-11-29 § What you sell): a tile per category pack (icon and
 * words from the registry, handed down by the server page), any number pressed; a warn line when none is pressed and for
 * each pack un-ticked that products use; its own save, which sends the list alone (saveSection's `only: 'sells'`, merged
 * over the stored row). Locked (a partner after handover, a support visit): the tiles disabled, the chip beside the title,
 * no save (Ask the owner sits in the page's header). Its own card: the page's save bar never writes the list.
 */
export function SellField({ tiles, saved, inUse, locked, version, onSaved }: {
  tiles: readonly Tile[]
  /** The stored list. */
  saved: readonly string[]
  /** Per pack, the store's products whose type is one of its starting charts. */
  inUse: Readonly<Record<string, number>>
  locked: boolean
  /** The row's version the page holds (the page's own save shares it). */
  version: number
  onSaved: (version: number, sells: string[]) => void
}) {
  const router = useRouter()
  const toast = useToast()
  const [sells, setSells] = useState<string[]>([...saved])
  const [pending, setPending] = useState(false)
  const toggle = (k: string) => setSells((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]))
  const dropped = tiles.filter((t) => saved.includes(t.key) && !sells.includes(t.key) && (inUse[t.key] ?? 0) > 0)

  async function save() {
    if (pending) return
    setPending(true)
    const r = await saveSection('store', { sells }, version, undefined, 'sells')
      .catch(() => ({ ok: false as const, error: 'We couldn’t save. Nothing was changed. Try again in a minute.' }))
    setPending(false)
    if (r.ok) { onSaved(r.version, tiles.map((t) => t.key).filter((k) => sells.includes(k))); toast.ok(SELL_WORDS.saved); router.refresh(); return }
    const reload = { label: 'Reload', run: () => window.location.reload() }
    const conflict = 'conflict' in r && r.conflict, refused = 'locked' in r && r.locked
    toast.error(r.error, refused ? { sub: OWNER_ONLY_WORDS.nothingChanged, action: reload } : conflict ? { action: reload } : undefined)
  }

  return (
    <>
      {locked ? (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <h2 className="text-section font-semibold">{SELL_WORDS.title}</h2>
          <Badge>{OWNER_ONLY_WORDS.chip}</Badge>
        </div>
      ) : <h2 className="text-section font-semibold">{SELL_WORDS.title}</h2>}
      {/* One column of tiles and lines: a gap, not space-y, so the empty live region adds no room under the tiles. */}
      <div className="flex flex-col gap-3">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2" role="group" aria-label={SELL_WORDS.title}>
        {tiles.map((t) => (
          <button key={t.key} type="button" aria-pressed={sells.includes(t.key)} disabled={locked} onClick={() => toggle(t.key)}
            className="flex min-h-12 items-center gap-2 rounded-mid border border-edge bg-card px-2.5 text-left text-label font-medium transition-[border-color,box-shadow,background-color] duration-fast ease-standard aria-pressed:border-primary aria-pressed:bg-select aria-pressed:shadow-[inset_0_0_0_1px_var(--primary)] disabled:cursor-default disabled:opacity-80">
            <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 flex-none fill-none stroke-muted-foreground [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.5]"><path d={t.icon} /></svg>
            {t.label}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="space-y-2 empty:hidden">
        {!sells.length ? <p className="rounded-mid bg-warn px-3 py-2.5 text-label font-normal text-warn-text">{SELL_WORDS.none}</p>
          : dropped.map((t) => <p key={t.key} className="rounded-mid bg-warn px-3 py-2.5 text-label font-normal text-warn-text">{SELL_WORDS.inUse(inUse[t.key]!, t.label)}</p>)}
      </div>
      </div>
      {!locked && (
        <div className="flex">
          <Button type="button" busy={pending} onClick={save} className="max-md:w-full">{SELL_WORDS.save}</Button>
        </div>
      )}
    </>
  )
}
