'use client'

import { useEffect, useState } from 'react'
import { Dialog } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { BrandDecision } from './notices/brand-decision'

const KEY = 'console:needs-you:not-now'

function dismissed(): string[] { try { return JSON.parse(sessionStorage.getItem(KEY) ?? '[]') } catch { return [] } }

/** The one popup kind for a decision that already happened and now blocks someone (D·1,
 *  docs/plans/2026-12-02-partner-notices.md), built on the existing Dialog rather than a new primitive — only the
 *  trigger (shown once per session on load, not a click) is new. Shown once per browser session per proposal;
 *  "Not now" never repeats it this session, deciding clears it for whoever else might also see it, on their next
 *  load (the source itself settles, so there is nothing left to show). Reuses BrandDecision's own action, toast and
 *  stale-reload handling — nothing duplicated here. */
export type NeedsYouPopupProps = { id: string; kind: 'brand' | 'checkout' }

export function NeedsYouPopup({ id, kind }: NeedsYouPopupProps) {
  const [open, setOpen] = useState(false)
  useEffect(() => { if (!dismissed().includes(id)) setOpen(true) }, [id])
  const notNow = () => { sessionStorage.setItem(KEY, JSON.stringify([...dismissed(), id])); setOpen(false) }
  return (
    <Dialog open={open} onClose={notNow} onDismiss={notNow} title="A partner's change needs you"
      actions={<>
        <BrandDecision id={id} kind={kind} onDone={() => setOpen(false)} className="contents" />
        <Button variant="ghost" data-autofocus onClick={notNow}>Not now</Button>
      </>} />
  )
}
