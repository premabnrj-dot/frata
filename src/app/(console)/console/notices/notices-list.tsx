'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Bell } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Panel } from '@/components/ui/panel'
import { noticeLinkLabel, noticeTone, TYPE_LABEL } from '@/domains/email/notices'
import { dayMonthIN, momentIN } from '@/lib/format-date'
import { markNoticesReadAction } from './actions'
import { BrandDecision } from './brand-decision'
import type { ShownNotice } from '@/lib/queries/notices'

type Tone = ReturnType<typeof noticeTone>
const TONE_DOT: Record<Tone, string> = { ok: 'bg-ok-mark', warn: 'bg-warn-mark', danger: 'bg-danger-mark', info: 'bg-info-mark', neutral: 'bg-neutral-mark' }
const TONE_RING: Record<Tone, string> = { ok: 'border-ok-mark', warn: 'border-warn-mark', danger: 'border-danger-mark', info: 'border-info-mark', neutral: 'border-neutral-mark' }
const TONE_TILE: Record<Tone, string> = { ok: 'bg-ok text-ok-text', warn: 'bg-warn text-warn-text', danger: 'bg-danger text-danger-text', info: 'bg-info text-info-text', neutral: 'bg-neutral text-neutral-text' }

const BRAND_STATE = { approved: ['ok', 'Approved'], declined: ['neutral', 'Declined'], replaced: ['neutral', 'Replaced'] } as const

function badgeFor(n: ShownNotice): { tone: Tone; label: string } {
  if (n.brand && n.brand.state !== 'open') { const [tone, label] = BRAND_STATE[n.brand.state]; return { tone, label } }
  return { tone: noticeTone(n.type), label: TYPE_LABEL[n.type] }
}

/** Opening a notice marks it read now, not rendering the list (D·1: the Unread filter would otherwise clear itself
 *  the moment it's opened). Colour by kind: one source, noticeTone, read by both the badge and the dot (filled
 *  unread, a ring once read — one mark does both jobs). A waiting brand/checkout change stays expanded in the
 *  list, Approve/Decline right there (mockup § Unread) — the drawer is for reading, not for the one row that
 *  still needs a decision. */
export function NoticesList({ notices, decides, now }: { notices: ShownNotice[]; decides: boolean; now: Date }) {
  const [openId, setOpenId] = useState<string | null>(null)
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(() => new Set())
  const open = notices.find((n) => n.id === openId) ?? null
  const isRead = (n: ShownNotice) => n.read || readIds.has(n.id)

  const groups = useMemo(() => {
    const out: { label: string; rows: ShownNotice[] }[] = []
    for (const n of notices) {
      const label = momentIN(n.at, now).split(', ')[0]!
      const last = out[out.length - 1]
      if (last?.label === label) last.rows.push(n); else out.push({ label, rows: [n] })
    }
    return out
  }, [notices, now])

  const openRow = (id: string) => {
    setOpenId(id)
    if (!isRead(notices.find((n) => n.id === id)!)) {
      setReadIds((s) => new Set(s).add(id))
      void markNoticesReadAction([id])
    }
  }
  const markAllRead = () => {
    const ids = notices.filter((n) => !isRead(n)).map((n) => n.id)
    if (!ids.length) return
    setReadIds((s) => new Set([...s, ...ids]))
    void markNoticesReadAction(ids)
  }
  const unreadCount = notices.filter((n) => !isRead(n)).length

  if (!notices.length) return (
    <Panel title="No notices yet">
      <span aria-hidden="true" className="mx-auto mb-2 grid size-12 place-items-center rounded-lg bg-info text-info-text"><Bell className="size-6" /></span>
    </Panel>
  )
  return (
    <>
      {unreadCount ? <div className="flex justify-end px-4 pt-2 pb-1"><Button variant="link" onClick={markAllRead}>Mark all read</Button></div> : null}
      <ul className="divide-y divide-border">
        {groups.flatMap((g) => [
          <li key={g.label} aria-hidden="true" className="bg-muted px-4 py-1.5 text-xs font-semibold text-muted-foreground uppercase">{g.label}</li>,
          ...g.rows.map((n) => {
            const tone = badgeFor(n).tone
            const read = isRead(n)
            const decide = n.brand?.state === 'open' && decides
            const dot = <span aria-hidden="true" className={`mt-2 size-2 shrink-0 rounded-full ${read ? `border ${TONE_RING[tone]}` : TONE_DOT[tone]}`} />
            const meta = <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><Badge tone={badgeFor(n).tone}>{badgeFor(n).label}</Badge></span>
            const time = <span className="shrink-0 pt-0.5 text-xs text-muted-foreground">{momentIN(n.at, now).split(', ')[1]}</span>
            if (decide) {
              return (
                <li key={n.id} className="flex w-full items-start gap-3 px-4 py-3">
                  {dot}
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{n.title}<span className="sr-only"> (new)</span></span>
                    {n.body ? <span className="block text-sm text-muted-foreground">{n.body}</span> : null}
                    {meta}
                    <BrandDecision id={n.brand!.id} kind={n.brand!.kind} />
                  </span>
                  {time}
                </li>
              )
            }
            return (
              <li key={n.id}>
                <button type="button" onClick={() => openRow(n.id)} className="flex w-full min-h-11 items-start gap-3 px-4 py-3 text-left hover:bg-accent">
                  {dot}
                  <span className="min-w-0 flex-1">
                    <span className={`block ${read ? '' : 'font-semibold'}`}>{n.title}{read ? null : <span className="sr-only"> (new)</span>}</span>
                    {n.body ? <span className="block truncate text-sm text-muted-foreground">{n.body}</span> : null}
                    {meta}
                  </span>
                  {time}
                </button>
              </li>
            )
          }),
        ])}
      </ul>
      <Dialog open={!!open} onClose={() => setOpenId(null)} onDismiss={() => setOpenId(null)} variant="drawer"
        title={open?.title ?? ''}
        picto={<span aria-hidden="true" className={`grid size-9 shrink-0 place-items-center rounded-lg ${TONE_TILE[open ? badgeFor(open).tone : 'neutral']}`}><Bell className="size-4.5" /></span>}
        actions={open?.href && open.brand?.state !== 'declined' && open.brand?.state !== 'replaced'
          ? <Link href={open.href} className="inline-flex min-h-9 items-center rounded-md border border-edge bg-card px-3 text-sm font-medium shadow-sm hover:bg-accent" onClick={() => setOpenId(null)}>{noticeLinkLabel(open.href)}</Link> : undefined}>
        {open?.body ? <p className="text-sm">{open.body}</p> : null}
        {open?.brand ? (
          <dl className="grid gap-2 text-sm">
            <div className="flex gap-2"><dt className="w-20 shrink-0 text-muted-foreground">Changed</dt><dd>{open.body}</dd></div>
            {open.brand.decidedAt ? <div className="flex gap-2"><dt className="w-20 shrink-0 text-muted-foreground">Decided</dt><dd>{badgeFor(open).label}, {dayMonthIN(open.brand.decidedAt)}</dd></div> : null}
          </dl>
        ) : null}
        {open?.brand?.state === 'open' && decides ? <BrandDecision id={open.brand.id} kind={open.brand.kind} onDone={() => setOpenId(null)} /> : null}
      </Dialog>
    </>
  )
}
