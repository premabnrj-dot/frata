'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Panel } from '@/components/ui/panel'
import { noticeTone, TYPE_LABEL } from '@/domains/email/notices'
import { momentIN } from '@/lib/format-date'
import { markNoticesReadAction } from './actions'
import { BrandDecision } from './brand-decision'
import type { ShownNotice } from '@/lib/queries/notices'

const TONE_DOT: Record<ReturnType<typeof noticeTone>, string> = {
  ok: 'bg-ok-mark', warn: 'bg-warn-mark', danger: 'bg-danger-mark', info: 'bg-info-mark', neutral: 'bg-neutral-mark',
}
const TONE_RING: Record<ReturnType<typeof noticeTone>, string> = {
  ok: 'border-ok-mark', warn: 'border-warn-mark', danger: 'border-danger-mark', info: 'border-info-mark', neutral: 'border-neutral-mark',
}

const BRAND_STATE = { approved: ['ok', 'Approved'], declined: ['neutral', 'Declined'], replaced: ['neutral', 'Replaced'] } as const

function badgeFor(n: ShownNotice): { tone: 'ok' | 'warn' | 'danger' | 'info' | 'neutral'; label: string } {
  if (n.brand && n.brand.state !== 'open') { const [tone, label] = BRAND_STATE[n.brand.state]; return { tone, label } }
  return { tone: noticeTone(n.type), label: TYPE_LABEL[n.type] }
}

/** Opening a notice marks it read now, not rendering the list (D·1: the Unread filter would otherwise clear itself
 *  the moment it's opened). Colour by kind: one source, noticeTone, read by both the badge and the dot (filled
 *  unread, a ring once read — one mark does both jobs). */
export function NoticesList({ notices, decides, now }: { notices: ShownNotice[]; decides: boolean; now: Date }) {
  const router = useRouter()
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

  if (!notices.length) return <Panel title="No notices yet" />
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-2 pb-1">
        <p className="text-sm text-muted-foreground">{unreadCount ? `${unreadCount} unread` : 'All read'}</p>
        {unreadCount ? <Button variant="link" onClick={markAllRead}>Mark all read</Button> : null}
      </div>
      <ul className="divide-y divide-border">
        {groups.map((g) => (
          <li key={g.label}>
            <p className="bg-muted px-4 py-1.5 text-xs font-semibold text-muted-foreground uppercase">{g.label}</p>
            <ul className="divide-y divide-border">
              {g.rows.map((n) => {
                const tone = badgeFor(n).tone
                const read = isRead(n)
                return (
                  <li key={n.id}>
                    <button type="button" onClick={() => openRow(n.id)} className="flex w-full min-h-11 items-start gap-3 px-4 py-3 text-left hover:bg-accent">
                      <span aria-hidden="true" className={read ? `mt-2 size-2 shrink-0 rounded-full border ${TONE_RING[tone]}` : `mt-2 size-2 shrink-0 rounded-full ${TONE_DOT[tone]}`} />
                      <span className="min-w-0 flex-1">
                        <span className={`block ${read ? '' : 'font-semibold'}`}>{n.title}{read ? null : <span className="sr-only"> (new)</span>}</span>
                        {n.body ? <span className="block truncate text-sm text-muted-foreground">{n.body}</span> : null}
                        <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <Badge tone={badgeFor(n).tone}>{badgeFor(n).label}</Badge>{momentIN(n.at, now).split(', ')[1]}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </li>
        ))}
      </ul>
      <Dialog open={!!open} onClose={() => setOpenId(null)} onDismiss={() => setOpenId(null)} variant="drawer"
        title={open?.title ?? ''}
        actions={open?.href && open.brand?.state !== 'declined' && open.brand?.state !== 'replaced'
          ? <Link href={open.href} className="inline-flex min-h-9 items-center text-sm font-medium underline underline-offset-4" onClick={() => setOpenId(null)}>Open</Link> : undefined}>
        {open?.body ? <p className="text-sm">{open.body}</p> : null}
        {open?.brand?.state === 'open' && decides ? <BrandDecision id={open.brand.id} kind={open.brand.kind} onDone={() => { setOpenId(null); router.refresh() }} /> : null}
      </Dialog>
    </>
  )
}
