'use client'

import { useRouter } from 'next/navigation'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { STUDIO_ICONS } from '@/components/icons/studio-icons'
import { Button, Spinner } from '@/components/ui/button'
import { FieldError, fieldProps } from '@/components/ui/field-error'
import { useToast } from '@/components/ui/toast'
import { Agent, Person, StopCard } from '@/components/studio/chat-parts'
import { STUDIO_WORDS as W, refusedWords } from '@/domains/studio/words'
import { noticeOf, versionTag } from '@/domains/studio/screen'
import { cn } from '@/lib/utils'
import type { Chat, ChatCard, ChatLine, StudioCredits } from '@/lib/queries/studio'
import { RefusalAction } from './refusal'
import { PREVIEW_AGAIN } from '@/domains/studio/words'
import type { SiteView } from '@/lib/studio/with-studio'
import { applyAction, dismissAction, sendAction, stopAction } from '../actions'
import { Screen, type ScreenApi } from './screen'
import dynamic from 'next/dynamic'
// A card loads when the chat first shows one (the page's script pin).
const Steps = dynamic(() => import('@/components/studio/steps').then((m) => m.Steps))
const SitePart = dynamic(() => import('./site-more').then((m) => m.SitePart))
const ProposalCard = dynamic(() => import('./card').then((m) => m.ProposalCard), { loading: () => <span className="block h-24 rounded-lg border border-border bg-card" aria-hidden="true" /> })

// =============================================================================
// STUDIO, LIVE (plan docs/plans/2026-11-22-v3a-runtime.md R7; the screen as revised, docs/plans/2026-12-02-studio-screen.md,
// mockup 2026-12-02, owner-approved): the person's own chat on the Studio screen (./screen.tsx), the store's preview,
// the brand record in Design, the preview's checks and versions in the panel. The chat polls its rows route while a
// turn runs or a build is asked for or runs (3, 5, 10, 20 s), a keyset with each line once by id. Send, Stop, Apply and
// Not this are the page's actions; nothing here names a store, a session or a turn.
// =============================================================================

/** Drawn on the server and handed in as nodes (the page's script pin): `design`, the brand record as it is now
 *  (./brand-read.tsx); `empty`, Checks' and Versions' empty states. */
export type Empties = { checks: React.ReactNode; versions: React.ReactNode }
type Props = { site: SiteView; chat: Chat; credits: StudioCredits; design: React.ReactNode; empty: Empties; store: string; storeId: string; version: number | null
  /** A partner's Builder (V3b K7): cards show what the agent proposed, without Apply or Not this. */
  readOnly?: boolean }
/** Send's arrow and Stop's square, drawn as icon.tsx draws an icon (24 grid, 1.75 stroke, round), without its shared map
 *  of every icon (the page's script pin: the top row's icons load with the top row). */
const Glyph = ({ d }: { d: readonly [string, string] }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-4"><path d={d[0]} /><path d={d[1]} /></svg>
)
const BACKOFF = [3000, 3000, 5000, 5000, 10_000, 20_000]

function merge(lines: ChatLine[], more: ChatLine[]): ChatLine[] {
  const seen = new Set(lines.map((l) => l.id))
  return [...lines, ...more.filter((l) => !seen.has(l.id))].sort((a, b) => a.seq - b.seq)
}

/** The person switched stores in another tab: this tab shows the store it now acts on, never sends to the other. */
const reload = () => window.location.reload()
export function StudioApp({ site: firstSite, store, storeId, chat: first, credits, design, empty, version, readOnly = false }: Props) {
  const router = useRouter()
  const toast = useToast()
  const [chat, setChat] = useState<Chat>(first)
  const [site, setSite] = useState<SiteView>(firstSite)
  // What the screen says when the build moves (queued, building, ready, failed): never on the first paint.
  const [notice, setNotice] = useState('')
  const [cards, setCards] = useState<Map<string, ChatCard>>(() => new Map(first.cards.map((c) => [c.id, c])))
  const [text, setText] = useState('')
  const [refused, setRefused] = useState<string | null>(null)
  const [why, setWhy] = useState<string | null>(null)
  const [dayLimit, setDayLimit] = useState(false)
  const [busyCard, setBusyCard] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const tries = useRef(0)
  const feedEnd = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const working = chat.turn?.state === 'sending' || chat.turn?.state === 'running'

  // The poll: after the last line, while a turn runs or a build is asked for or runs (the preview card rides the same
  // answer); each answer resets the wait when something new came.
  const poll = useCallback(async () => {
    const after = chat.lines.at(-1)?.seq
    const q = new URLSearchParams({ store: storeId, ...(after !== undefined ? { after: String(after) } : {}) })
    const r = await fetch(`/partner/studio/rows?${q}`, { cache: 'no-store' }).catch(() => null)
    // 409: another store now (another tab). 403: the person is no longer let in (signed out, removed, unassigned, the
    // switch off): the page draws what the door says now (pen test 2026-11-29, security review LOW-1).
    if (r?.status === 409 || r?.status === 403) { reload(); return false }
    if (!r?.ok) return false
    const { site: built, ...next } = (await r.json()) as Chat & { site?: SiteView }
    if (built) setSite(built)
    const moved = built?.card.state !== undefined && built.card.state !== site.card.state
    if (moved && built.card.said) setNotice(built.card.said)
    if (next.sessionId !== chat.sessionId) { setChat(next); setCards(new Map(next.cards.map((c) => [c.id, c]))); return true }
    setChat((c) => ({ ...next, lines: merge(c.lines, next.lines) }))
    setCards((m) => { const n = new Map(m); for (const c of next.cards) n.set(c.id, c); return n })
    return moved || next.lines.length > 0 || next.turn?.state !== chat.turn?.state
  }, [chat.lines, chat.sessionId, chat.turn?.state, storeId, site.card.state])
  const building = site.card.state === 'queued' || site.card.state === 'building'
  useEffect(() => {
    if (!working && !building) { tries.current = 0; return }
    const t = setTimeout(async () => {
      const moved = await poll()
      tries.current = moved ? 0 : Math.min(tries.current + 1, BACKOFF.length - 1)
      setChat((c) => ({ ...c })) // schedule the next read
    }, BACKOFF[tries.current])
    return () => clearTimeout(t)
  }, [working, building, poll, chat])
  const card = site.card
  const latest = site.rows[0] ?? null
  const mark = useMemo(() => noticeOf(card, latest?.id ?? null), [card, latest?.id])

  // The newest line in view whenever the chat grows or the turn changes state.
  const turnState = chat.turn?.state
  useEffect(() => { feedEnd.current?.scrollIntoView({ block: 'end' }) }, [chat.lines.length, turnState, refused, card.state])

  const send = (words: string) => start(async () => {
    setRefused(null); setWhy(null)
    const r = await sendAction({ text: words, store: storeId })
    if (!r.ok && r.why === 'moved') return reload()
    if (!r.ok) {
      const line = refusedWords(r.why, credits.owner ? null : credits.ownerFirst, credits.owner && !credits.linkId)
      setDayLimit(r.why === 'person_day' || r.why === 'platform_day')
      // A Send that became a turn (and failed on our side) is in the chat now: the box is cleared for the next one.
      if (r.why === 'start' || r.why === 'send' || r.why === 'budget') setText('')
      if (line) { setRefused(line); setWhy(r.why) }
      // start, send, budget: the turn's own card says so (state 5); an error that left no turn, a toast.
      else if (r.why === 'error') toast.error(W.failed.title, { sub: W.failed.line })
      await poll()
      return
    }
    setText('')
    setDayLimit(false)
    tries.current = 0
    await poll()
  })
  const stop = () => start(async () => { if ((await stopAction({ store: storeId })).moved) return reload(); await poll(); box.current?.focus() })
  const lastAsk = [...chat.lines].reverse().find((l) => l.kind === 'person')?.text ?? ''
  /** After Apply or Not this, its buttons leave: focus stays on the card (design-system review of R7). */
  const keepFocus = (id: string) => requestAnimationFrame(() => document.getElementById(`card-${id}-frame`)?.focus())
  /** Ask the agent to fix (owner call 7): fills the box with the check, never sends; the person sends it. */
  const askFix = (api: ScreenApi) => (name: string, line: string) => {
    setText(`Fix the ${name} check. ${line.replace(/\.$/, '')}.`); setRefused(null); setWhy(null); api.toChat()
    requestAnimationFrame(() => box.current?.focus())
  }

  const apply = (c: ChatCard) => start(async () => {
    setBusyCard(c.id)
    const r = await applyAction({ id: c.id, version })
    setBusyCard(null)
    setCards((m) => new Map(m).set(c.id, r.ok ? { ...c, state: r.sent ? 'sent' : 'applied', reason: null } : { ...c, state: 'refused', reason: r.error }))
    keepFocus(c.id)
    if (r.ok && r.sent) toast.ok('Sent to the owner.')
    else if (r.ok) { toast.ok('Applied to Brand.'); router.refresh() }
  })
  const dismiss = (c: ChatCard) => start(async () => {
    const r = await dismissAction({ id: c.id })
    if (r.ok) { setCards((m) => new Map(m).set(c.id, { ...c, state: 'dismissed' })); keepFocus(c.id) }
  })

  const last = chat.lines.at(-1)
  const feed = () => (
    <div className="flex min-h-0 flex-col gap-3 overflow-auto p-4 outline-none focus-visible:ring-3 focus-visible:ring-halo" aria-live="polite" aria-relevant="additions" tabIndex={0} aria-label="Chat messages">
      <span aria-hidden="true" className="flex-1" />
      {chat.lines.length === 0 && !working ? <p className="py-10 text-center text-muted-foreground">{W.empty}</p> : null}
      {chat.lines.map((l) => {
        if (l.kind === 'person') return <Person key={l.id}>{l.text}</Person>
        if (l.kind === 'agent') return <Agent key={l.id} writing={working && l === last}>{l.text}</Agent>
        const card = l.proposalId ? cards.get(l.proposalId) : undefined
        return card ? <div key={l.id} className="max-w-[92%]"><ProposalCard card={card} readOnly={readOnly} busy={busyCard === card.id && pending} onApply={() => apply(card)} onDismiss={() => dismiss(card)} onReload={() => router.refresh()} /></div> : null
      })}
      {/* The request's five steps; the build ask is read from the turn's own work lines (src/domains/studio/steps.ts). */}
      <Suspense><Steps turn={chat.turn?.state ?? null} lines={chat.lines} work={chat.turn?.work ?? []} card={card} /></Suspense>
      {chat.turn?.state === 'paused'
        ? <StopCard tone="warn" title={W.paused.title} line={W.paused.line} action={<Button size="sm" variant="secondary" busy={pending} onClick={() => send('Continue the request')}>{W.paused.action}</Button>} />
        : null}
      {chat.turn?.state === 'paused' && dayLimit ? <StopCard tone="warn" title={W.day.title} line={W.day.line} /> : null}
      {chat.turn?.state === 'failed'
        ? <StopCard tone="bad" title={W.failed.title} line={W.failed.line} action={lastAsk ? <Button size="sm" variant="secondary" busy={pending} onClick={() => send(lastAsk)}>{W.failed.action}</Button> : undefined} />
        : null}
      {/* A build that did not finish: in the chat, beside the box (owner call 2). */}
      <Suspense><SitePart part="stop" card={card} busy={pending} canTry={!readOnly && !working} onTry={() => send(PREVIEW_AGAIN)} /></Suspense>
      <div ref={feedEnd} aria-hidden="true" />
    </div>
  )

  // A build can't be stopped from Studio (phases 0–1): while one runs, Send stays, off (Deviations), never a Stop that stops nothing.
  const off = building || !text.trim()
  const submit = () => { if (!working && !pending && !off) send(text) }
  const round = 'grid size-11 shrink-0 place-items-center rounded-full md:size-8'
  const composer = () => (
    <form className="grid gap-2 border-t border-line-soft px-3 pt-2.5 pb-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <div className="flex items-end gap-1.5 rounded-lg border border-input bg-card py-1.5 pr-1.5 pl-3 focus-within:border-ring focus-within:ring-3 focus-within:ring-halo">
        <textarea ref={box} name="ask" rows={1} aria-label="Ask for a change" value={text} maxLength={2000} placeholder="Ask for a change"
          onChange={(e) => { setText(e.target.value); if (refused) { setRefused(null); setWhy(null) } }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() } }}
          {...fieldProps('ask', refused)} className="max-h-30 min-h-9 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-sm outline-none [field-sizing:content] placeholder:text-text-3 md:min-h-8" />
        {working
          ? <button type="button" aria-label="Stop request" aria-disabled={pending || undefined} onClick={() => { if (!pending) stop() }} className={`${round} bg-line-soft text-foreground`}>
              {pending ? <Spinner className="size-4" /> : <Glyph d={STUDIO_ICONS.stop} />}
            </button>
          : <button type="submit" aria-label="Send message" aria-disabled={pending || off || undefined}
              className={cn(round, 'bg-primary text-primary-foreground', off && !pending ? 'opacity-50' : 'hover:bg-primary-hover')}>
              {pending ? <Spinner className="size-4" /> : <Glyph d={STUDIO_ICONS.send} />}
            </button>}
      </div>
      {refused ? <div className="flex flex-wrap items-center justify-between gap-2">
        <FieldError name="ask" message={refused} />
        {why && credits.owner ? <RefusalAction why={why} linkId={credits.linkId} onDone={() => { setRefused(null); setWhy(null) }} /> : null}
      </div> : null}
    </form>
  )

  return (
    <Screen store={store} feed={feed} composer={composer} tag={versionTag(card, latest?.version ?? null)} link={card.shown?.link ?? null} notice={mark} said={notice}
      panel={{
        design,
        checks: (api) => (card.shown && card.shown.checksPassed !== null ? <Suspense><SitePart part="checks" card={card} onFix={askFix(api)} /></Suspense> : empty.checks),
        versions: site.rows.length ? <Suspense><SitePart part="versions" rows={site.rows} /></Suspense> : empty.versions,
        toFix: card.toFix,
      }} />
  )
}
