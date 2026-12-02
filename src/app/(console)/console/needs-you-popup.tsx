'use client'

import { useEffect, useState } from 'react'
import { Bell } from 'lucide-react'
import { Dialog } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { BrandDecision } from './notices/brand-decision'
import { needsYouDetailAction } from './notices/actions'

const KEY = 'console:needs-you:not-now'

function dismissed(): string[] { try { return JSON.parse(sessionStorage.getItem(KEY) ?? '[]') } catch { return [] } }

/** The one popup kind for a decision that already happened and now blocks someone (D·1,
 *  docs/plans/2026-12-02-partner-notices.md), built on the existing Dialog rather than a new primitive — only the
 *  trigger (shown once per session on load, not a click) is new. Shown once per browser session per proposal;
 *  "Not now" never repeats it this session, deciding clears it for whoever else might also see it, on their next
 *  load (the source itself settles, so there is nothing left to show). Its own detail (who, what) is read once,
 *  only when it actually opens (navCounts' own check stays id+kind, mockup § "Needs you" popup, speed review P1).
 *  Reuses BrandDecision's own action, toast and stale-reload handling — nothing duplicated here. */
export type NeedsYouPopupProps = { id: string; kind: 'brand' | 'checkout' }

export function NeedsYouPopup({ id, kind }: NeedsYouPopupProps) {
  const [open, setOpen] = useState(false)
  const [detail, setDetail] = useState<{ title: string; summary: string } | null>(null)
  useEffect(() => {
    if (dismissed().includes(id)) return
    let on = true
    void needsYouDetailAction(id).then((d) => { if (on && d) { setDetail(d); setOpen(true) } })
    return () => { on = false }
  }, [id])
  const notNow = () => { sessionStorage.setItem(KEY, JSON.stringify([...dismissed(), id])); setOpen(false) }
  if (!detail) return null
  return (
    <Dialog open={open} onClose={notNow} onDismiss={notNow} title={detail.title} description={detail.summary}
      picto={<span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-warn text-warn-text"><Bell className="size-4.5" /></span>}
      actions={<>
        <BrandDecision id={id} kind={kind} onDone={() => setOpen(false)} className="contents" />
        <Button variant="ghost" data-autofocus onClick={notNow}>Not now</Button>
      </>} />
  )
}
