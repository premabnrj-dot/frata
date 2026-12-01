import { Icon } from '@/components/icons/icon'
import { ICON_BUTTON } from '@/components/ui/panel-rail'
import { StopCard } from '@/components/studio/chat-parts'
import { Badge, Tag } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ROW_TONE, type PreviewCard } from '@/domains/sites/preview'
import type { SiteView } from '@/lib/studio/with-studio'
import { PREVIEW_WORDS as P } from '@/domains/studio/preview-words'
import { cn } from '@/lib/utils'

// The preview card's parts (V2a 1·10; workbench mockup 2026-11-22 screen 1 `.cbar`'s "Preview · v7" tag and "Open preview in a
// new tab" button, the Versions rows, the Checks row): the status chip, the shown preview's time and link, a build that did
// not finish, the Versions rows and the Checks row. Loaded with next/dynamic from studio-app.tsx (the page's script pin).
// What each state shows comes from src/domains/sites/preview.ts; words from PREVIEW_WORDS. Props only: no clock, no fetch.

const CHIP_TONE: Record<string, 'info' | 'danger' | 'warn' | 'neutral'> = { queued: 'info', building: 'info', failed: 'danger', stale: 'warn', canceled: 'neutral', not_set_up: 'neutral' }

/** The preview bar's right side: the build's status, the shown preview's time, and its link (a new tab). */
function PreviewBar({ card }: { card: PreviewCard }) {
  const s = card.state
  if (s === 'none') return null
  const shown = card.shown
  return (
    <div data-preview-card={s} className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
      {card.chip ? <Badge tone={CHIP_TONE[s]}>{card.chip}</Badge> : null}
      {shown?.checksPassed === false ? <Badge tone="warn">{P.checks.fix}</Badge> : null}
      {shown ? <Tag><time dateTime={shown.at}>{P.tag} · {shown.label}</time></Tag> : null}
      {shown?.link
        ? <a href={shown.link} target="_blank" rel="noopener noreferrer" aria-label={P.open} title={P.open} className={ICON_BUTTON}><Icon name="external" className="size-4" /></a>
        : null}
    </div>
  )
}

/** A build that did not finish: the chat's own stop card, with Try again (never for a Builder, nor while a turn runs). */
function PreviewStop({ card, onTry, busy, canTry }: { card: PreviewCard; onTry: () => void; busy: boolean; canTry: boolean }) {
  const s = card.state
  if (s !== 'failed' && s !== 'stale' && s !== 'canceled') return null
  const w = P.stop[s]
  return (
    <div className="border-b border-border bg-card p-2">
      <StopCard tone={s === 'failed' ? 'bad' : 'warn'} title={w.title} line={card.shown ? P.stop.kept : ''}
        action={canTry ? <Button size="sm" variant="secondary" busy={busy} onClick={onTry}>{w.action}</Button> : undefined} />
    </div>
  )
}

/** Versions: each build, newest first. The shown preview wears "Preview" (mockup `.ver` rows). */
function VersionsList({ rows }: { rows: SiteView['rows'] }) {
  const shownId = rows.find((r) => r.state === 'ready')?.id
  return (
    <ul className="grid">
      {rows.map((r) => {
        const chip = r.id === shownId ? { tone: 'ok' as const, words: P.tag }
          : r.state === 'requested' ? { tone: ROW_TONE.requested, words: P.chip.queued }
          : r.state === 'building' ? { tone: ROW_TONE.building, words: P.chip.building }
          : r.state === 'failed' || r.state === 'stale' || r.state === 'canceled' ? { tone: ROW_TONE[r.state], words: P.chip[r.state] }
          : null
        return (
          <li key={r.id} className={cn('flex min-h-11 items-center justify-between gap-2 border-b border-line-soft py-1.5 last:border-b-0')}>
            <span className="min-w-0 truncate">{r.when}</span>
            {chip ? <Badge tone={chip.tone}>{chip.words}</Badge> : null}
          </li>
        )
      })}
    </ul>
  )
}

/** Checks: whether the shown preview's checks passed (the verdict's lines are the gate's, never read here). */
function ChecksRow({ passed }: { passed: boolean }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-2">
      <span>{P.checksRow}</span>
      <Badge tone={passed ? 'ok' : 'warn'}>{passed ? P.checks.passed : P.checks.fix}</Badge>
    </div>
  )
}

/** One door for the page's one dynamic import (each `dynamic()` call costs the first load a few bytes). */
export type Part =
  | { part: 'bar'; card: PreviewCard }
  | { part: 'stop'; card: PreviewCard; onTry: () => void; busy: boolean; canTry: boolean }
  | { part: 'versions'; rows: SiteView['rows'] }
  | { part: 'checks'; passed: boolean }
export function SitePart(p: Part) {
  switch (p.part) {
    case 'bar': return <PreviewBar card={p.card} />
    case 'stop': return <PreviewStop card={p.card} onTry={p.onTry} busy={p.busy} canTry={p.canTry} />
    case 'versions': return <VersionsList rows={p.rows} />
    case 'checks': return <ChecksRow passed={p.passed} />
  }
}
