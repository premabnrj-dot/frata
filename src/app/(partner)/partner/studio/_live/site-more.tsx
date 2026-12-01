import { Icon } from '@/components/icons/icon'
import { ICON_BUTTON } from '@/components/ui/panel-rail'
import { StopCard } from '@/components/studio/chat-parts'
import { Badge, Tag } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { PreviewCard } from '@/domains/sites/preview'
import type { SiteView } from '@/lib/studio/with-studio'
import { PREVIEW_WORDS as P } from '@/domains/studio/preview-words'

// The preview card's parts (V2a 1·10; workbench mockup 2026-11-22 screen 1): the `.cbar`'s grey "Building" chip, its
// "Preview · v7" tag and "Open preview in a new tab" button, the stop card for a build that did not finish, the Versions
// `.ver` rows and the Checks `.chk` rows. Loaded with next/dynamic from studio-app.tsx (the page's script pin). Everything
// shown is derived on the server (src/domains/sites/preview.ts, studioSite): this file imports its types only, so no
// check list or URL rule reaches the browser. Props only: no clock, no fetch.

/** The preview bar's right side, as drawn: "Building" while a build is queued or running, the shown preview's tag and
 *  its link (a new tab). Nothing else: a build that did not finish is the stop card's. */
function PreviewBar({ card }: { card: PreviewCard }) {
  const s = card.state
  const shown = card.shown
  const chip = s === 'queued' || s === 'building' ? P.building : s === 'not_set_up' ? P.notSetUp : null
  if (!chip && !shown) return null
  return (
    <div data-preview-card={s} className="ml-auto flex shrink-0 items-center gap-2">
      {chip ? <Badge tone="neutral" className="shrink-0 whitespace-nowrap">{chip}</Badge> : null}
      {shown ? <Tag className="shrink-0 whitespace-nowrap">{P.tag} · v{shown.version}</Tag> : null}
      {shown?.link
        ? <a href={shown.link} target="_blank" rel="noopener noreferrer" aria-label={P.open} title={P.open} className={`${ICON_BUTTON} shrink-0`}><Icon name="external" className="size-4" /></a>
        : null}
    </div>
  )
}

/** A build that did not finish: the chat's own stop card, what happened and Build again (never for a Builder, nor while
 *  a turn runs). */
function PreviewStop({ card, onTry, busy, canTry }: { card: PreviewCard; onTry: () => void; busy: boolean; canTry: boolean }) {
  const s = card.state
  if (s !== 'failed' && s !== 'stale' && s !== 'canceled') return null
  return (
    <div className="border-b border-border bg-card p-2">
      <StopCard tone={s === 'failed' ? 'bad' : 'warn'} title={P.stop[s]} line={card.shown ? P.stop.kept : undefined}
        action={canTry ? <Button size="sm" variant="secondary" busy={busy} onClick={onTry}>{P.stop.action}</Button> : undefined} />
    </div>
  )
}

/** Versions: each build, newest first, by its number (mockup `.ver` rows); the shown one wears "Preview". */
function VersionsList({ rows }: { rows: SiteView['rows'] }) {
  return (
    <ul className="grid">
      {rows.map((r) => (
        <li key={r.id} data-version={r.version} className="flex min-h-11 items-center justify-between gap-2 border-b border-line-soft py-2 last:border-b-0">
          <span className="min-w-0 truncate">v{r.version} · {r.when}</span>
          {r.chip ? <Badge tone={r.chip.tone}>{r.chip.words}</Badge> : null}
        </li>
      ))}
    </ul>
  )
}

/** Checks on the shown preview: the header with its count, then one row a check (mockup `.chk`), failures first. With no
 *  rows (a Builder reads no verdict), the header alone says whether they passed. */
function ChecksList({ card }: { card: PreviewCard }) {
  const shown = card.shown
  if (!shown || shown.checksPassed === null) return null
  const fix = card.checks ? card.toFix : shown.checksPassed ? 0 : -1
  return (
    <div className="grid gap-1">
      <div className="flex min-h-11 items-center justify-between gap-2">
        <span>{P.checksOn} v{shown.version}</span>
        <Badge tone={fix === 0 ? 'ok' : 'warn'}>{fix === 0 ? P.passed : fix > 0 ? `${fix} ${P.toFix}` : P.fix}</Badge>
      </div>
      {card.checks
        ? <ul className="grid">
          {card.checks.map((c) => (
            <li key={c.name} data-check={c.ok ? 'ok' : 'fix'} className="grid gap-0.5 border-b border-line-soft py-2 last:border-b-0">
              <span>{c.name}</span>
              <small className="text-small text-text-3 font-num">{c.line}</small>
            </li>
          ))}
        </ul>
        : null}
    </div>
  )
}

/** One door for the page's one dynamic import (each `dynamic()` call costs the first load a few bytes). */
export type Part =
  | { part: 'bar'; card: PreviewCard }
  | { part: 'stop'; card: PreviewCard; onTry: () => void; busy: boolean; canTry: boolean }
  | { part: 'versions'; rows: SiteView['rows'] }
  | { part: 'checks'; card: PreviewCard }
export function SitePart(p: Part) {
  switch (p.part) {
    case 'bar': return <PreviewBar card={p.card} />
    case 'stop': return <PreviewStop card={p.card} onTry={p.onTry} busy={p.busy} canTry={p.canTry} />
    case 'versions': return <VersionsList rows={p.rows} />
    case 'checks': return <ChecksList card={p.card} />
  }
}
