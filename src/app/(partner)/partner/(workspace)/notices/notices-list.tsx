'use client'

import { useMemo, useState } from 'react'
import { Bell } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Panel } from '@/components/ui/panel'
import { PARTNER_NOTICE_LABEL, partnerNoticeTone, type PartnerNoticeKind } from '@/domains/partners/notices'
import { momentIN } from '@/lib/format-date'
import { markReadAction } from './actions'
import type { PartnerNoticeRow } from '@/lib/db/partner-notices'

type Tone = ReturnType<typeof partnerNoticeTone>
const TONE_DOT: Record<Tone, string> = { ok: 'bg-ok-mark', neutral: 'bg-neutral-mark' }
const TONE_RING: Record<Tone, string> = { ok: 'border-ok-mark', neutral: 'border-neutral-mark' }
const TONE_TILE: Record<Tone, string> = { ok: 'bg-ok text-ok-text', neutral: 'bg-neutral text-neutral-text' }
const BADGE_TONE: Record<Tone, 'ok' | 'neutral'> = { ok: 'ok', neutral: 'neutral' }

/** Partner workspace › Notices (D·1): the same component the console's page uses, visually — grouped by day,
 *  colour by kind, a drawer that marks read on open. Every kind here is FYI (no decision to make, no popup). */
export function PartnerNoticesList({ notices, now }: { notices: PartnerNoticeRow[]; now: Date }) {
  const [openId, setOpenId] = useState<string | null>(null)
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(() => new Set())
  const open = notices.find((n) => n.id === openId) ?? null
  const isRead = (n: PartnerNoticeRow) => n.read || readIds.has(n.id)

  const groups = useMemo(() => {
    const out: { label: string; rows: PartnerNoticeRow[] }[] = []
    for (const n of notices) {
      const label = momentIN(n.at, now).split(', ')[0]!
      const last = out[out.length - 1]
      if (last?.label === label) last.rows.push(n); else out.push({ label, rows: [n] })
    }
    return out
  }, [notices, now])

  const openRow = (id: string) => {
    setOpenId(id)
    if (!isRead(notices.find((n) => n.id === id)!)) { setReadIds((s) => new Set(s).add(id)); void markReadAction([id]) }
  }
  const markAllRead = () => {
    const ids = notices.filter((n) => !isRead(n)).map((n) => n.id)
    if (!ids.length) return
    setReadIds((s) => new Set([...s, ...ids])); void markReadAction(ids)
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
            const tone = partnerNoticeTone(n.kind)
            const read = isRead(n)
            return (
              <li key={n.id}>
                <button type="button" onClick={() => openRow(n.id)} className="flex w-full min-h-11 items-start gap-3 px-4 py-3 text-left hover:bg-accent">
                  <span aria-hidden="true" className={`mt-2 size-2 shrink-0 rounded-full ${read ? `border ${TONE_RING[tone]}` : TONE_DOT[tone]}`} />
                  <span className="min-w-0 flex-1">
                    <span className={`block ${read ? '' : 'font-semibold'}`}>{n.title}{read ? null : <span className="sr-only"> (new)</span>}</span>
                    {n.body ? <span className="block truncate text-sm text-muted-foreground">{n.body}</span> : null}
                    <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Badge tone={BADGE_TONE[tone]}>{PARTNER_NOTICE_LABEL[n.kind as PartnerNoticeKind]}</Badge>
                    </span>
                  </span>
                  <span className="shrink-0 pt-0.5 text-xs text-muted-foreground">{momentIN(n.at, now).split(', ')[1]}</span>
                </button>
              </li>
            )
          }),
        ])}
      </ul>
      <Dialog open={!!open} onClose={() => setOpenId(null)} onDismiss={() => setOpenId(null)} variant="drawer" title={open?.title ?? ''}
        picto={<span aria-hidden="true" className={`grid size-9 shrink-0 place-items-center rounded-lg ${TONE_TILE[open ? partnerNoticeTone(open.kind) : 'neutral']}`}><Bell className="size-4.5" /></span>}
        actions={undefined}>
        {open?.body ? <p className="text-sm">{open.body}</p> : null}
      </Dialog>
    </>
  )
}
