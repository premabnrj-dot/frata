import { StopCard } from '@/components/studio/chat-parts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { PreviewCard } from '@/domains/sites/preview'
import type { SiteView } from '@/lib/studio/with-studio'
import { PREVIEW_WORDS as P } from '@/domains/studio/preview-words'

// The preview card's parts (V2a 1·10; Studio screen mockup 2026-12-02, owner-approved): the stop card for a build that did
// not finish, now in the chat under the steps (owner call 2); the Versions rows (number, time, status only); the Checks
// rows, what needs fixing first, each with "Ask the agent to fix" (fills the chat box, never sends: owner call 7), and
// the passed ones folded into "N passed". Loaded with next/dynamic from studio-app.tsx (the page's script pin). Everything
// shown is derived on the server (src/domains/sites/preview.ts, studioSite): this file imports its types only, so no
// check list or URL rule reaches the browser. Props only: no clock, no fetch.

/** A build that did not finish: what happened, why (when there is a plain reason) and Build again (never for a Builder,
 *  nor while a turn runs). The title stays as approved; the reason leads the line. */
function PreviewStop({ card, onTry, busy, canTry }: { card: PreviewCard; onTry: () => void; busy: boolean; canTry: boolean }) {
  const s = card.state
  if (s !== 'failed' && s !== 'stale' && s !== 'canceled') return null
  const line = [card.reason, card.shown && !card.reason?.includes(P.stop.kept) ? P.stop.kept : null].filter(Boolean).join(' ')
  return (
    <div data-preview-card={s}>
      <StopCard tone={s === 'failed' ? 'bad' : 'warn'} title={P.stop[s]} line={line || undefined}
        action={canTry ? <Button size="sm" variant="secondary" busy={busy} onClick={onTry}>{P.stop.action}</Button> : undefined} />
    </div>
  )
}

/** Versions: each build, newest first, by its number and time, with its status (mockup Versions rows). */
function VersionsList({ rows }: { rows: SiteView['rows'] }) {
  return (
    <ul className="grid">
      {rows.map((r) => (
        <li key={r.id} data-version={r.version} className="flex min-h-10 items-center justify-between gap-2.5 border-b border-line-soft last:border-b-0">
          <span className="min-w-0 truncate text-muted-foreground">v{r.version} · {r.when}</span>
          {r.chip ? <Badge tone={r.chip.tone}>{r.chip.words}</Badge> : null}
        </li>
      ))}
    </ul>
  )
}

/** Checks on the shown preview: each to fix, then the passed ones folded into one line (mockup `.chk`, `details.pass`).
 *  With no rows (a Builder reads no verdict), one line says whether they passed. */
function ChecksList({ card, onFix }: { card: PreviewCard; onFix: ((name: string, line: string) => void) | null }) {
  const shown = card.shown
  if (!shown || shown.checksPassed === null) return null
  const dot = (tone: 'fix' | 'ok') => <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${tone === 'fix' ? 'bg-warn-mark' : 'bg-ok-mark'}`} />
  if (!card.checks) {
    return <p data-checks={shown.checksPassed ? 'passed' : 'fix'} className={`flex items-center gap-2 py-2.5 font-medium ${shown.checksPassed ? 'text-ok-text' : 'text-warn-text'}`}>{dot(shown.checksPassed ? 'ok' : 'fix')}{shown.checksPassed ? P.passed : P.fix}</p>
  }
  const fix = card.checks.filter((c) => !c.ok), ok = card.checks.filter((c) => c.ok)
  return (
    <div className="grid">
      {fix.map((c) => (
        <div key={c.name} data-check="fix" className="grid justify-items-start gap-1.5 border-b border-line-soft py-2.5">
          <span className="flex items-center gap-2 font-medium">{dot('fix')}{c.name}</span>
          <small className="text-label text-muted-foreground font-num">{c.line}</small>
          {onFix ? <Button size="sm" variant="secondary" onClick={() => onFix(c.name, c.line)}>{P.askFix}</Button> : null}
        </div>
      ))}
      {ok.length
        ? <details className="group">
            <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 font-medium text-ok-text">{dot('ok')}{ok.length} {P.passedCount}</summary>
            <ul className="grid pl-4">{ok.map((c) => <li key={c.name} data-check="ok" className="py-1.5 text-muted-foreground">{c.name}</li>)}</ul>
          </details>
        : null}
    </div>
  )
}

/** One door for the page's one dynamic import (each `dynamic()` call costs the first load a few bytes). */
export type Part =
  | { part: 'stop'; card: PreviewCard; onTry: () => void; busy: boolean; canTry: boolean }
  | { part: 'versions'; rows: SiteView['rows'] }
  | { part: 'checks'; card: PreviewCard; onFix: ((name: string, line: string) => void) | null }
export function SitePart(p: Part) {
  switch (p.part) {
    case 'stop': return <PreviewStop card={p.card} onTry={p.onTry} busy={p.busy} canTry={p.canTry} />
    case 'versions': return <VersionsList rows={p.rows} />
    case 'checks': return <ChecksList card={p.card} onFix={p.onFix} />
  }
}
