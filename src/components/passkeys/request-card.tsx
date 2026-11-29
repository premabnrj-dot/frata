'use client'

import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { ReadCode } from '@/components/passkeys/partner-frame'
import { momentIN, timeIN } from '@/lib/format-date'

// =============================================================================
// FILE: src/components/passkeys/request-card.tsx — the one approver card (passkeys-simpler mockup screens 11, 11a, 12):
// Pia in Partner › Team, a master admin in Frrata Admin › Partners and Staff. Allow passkey confirms the approver's
// own passkey, then shows a code to send; the code lives in this component's state only. Stop request ends it.
// =============================================================================

type Answer<T> = { ok: true; value?: T } | { ok: false; error: string }

export type RequestCardProps = {
  /** The person asking: "Arjun Rao" or an email. */
  who: string
  /** Their role, when the screen knows it: "Lead". */
  role?: string
  /** "Arjun" or the email's first part, for "Send Arjun this code". */
  first: string
  createdAt: string
  device?: string | null
  city?: string | null
  allowedUntil: string | null
  /** Under Team's own person row the card drops its name line (screen 11: one row); Admin › Partners titles it (screen 12). */
  title?: string | null
  /** The chip while not yet allowed: 'Asked for a new passkey' (screens 11, Staff) or 'Waiting' (screen 12). */
  asked?: string
  /** Confirms the approver's passkey, then allows. Returns the code to send. */
  allow: () => Promise<Answer<{ code: string }>>
  /** Confirms the approver's passkey, then stops the request. */
  stop: () => Promise<Answer<unknown>>
  /** The server's list changes (refresh the page). */
  onDone?: () => void
}

export function RequestCard({ who, role, first, createdAt, device, city, allowedUntil, title, asked = 'Asked for a new passkey', allow, stop, onDone }: RequestCardProps) {
  const toast = useToast()
  const [now, setNow] = useState<Date | null>(null)
  const [busy, setBusy] = useState<'allow' | 'stop' | null>(null)
  const [sent, setSent] = useState<{ code: string; ends: Date } | null>(null)
  useEffect(() => { setNow(new Date()) }, []) // clock-ok: after mount, never at render
  const facts = [device, city, now ? momentIN(createdAt, now) : null].filter(Boolean).join(' · ')

  const doAllow = async () => {
    setBusy('allow'); toast.dismiss()
    const r = await allow()
    setBusy(null)
    if (!r.ok || !r.value) return toast.error(r.ok ? 'We couldn’t allow that. Nothing was changed. Try again.' : r.error)
    setSent({ code: r.value.code, ends: allowedUntil ? new Date(allowedUntil) : new Date(Date.now() + 15 * 60_000) }) // clock-ok: in a handler
    onDone?.()
  }
  const doStop = async () => {
    setBusy('stop'); toast.dismiss()
    const r = await stop()
    setBusy(null)
    if (!r.ok) return toast.error(r.error)
    setSent(null); toast.ok('Request stopped.'); onDone?.()
  }

  const allowed = !!sent || !!allowedUntil
  return (
    <div className="grid gap-2.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          {title !== null && <p className="truncate font-medium">{title ?? `${who}${role ? ` · ${role}` : ''}`}</p>}
          {facts && <p className="text-small text-muted-foreground">{facts}</p>}
        </div>
        <Badge tone={allowed ? 'info' : 'warn'}>{allowed ? 'Allowed' : asked}</Badge>
      </div>
      {sent ? (
        <div className="grid gap-2 rounded-mid border border-border px-3 py-2.5">
          <span className="font-medium">Send {first} this code</span>
          <ReadCode code={sent.code} />
          {/* The code's whole worth is the channel (security review P2 M2): never the inbox that asked. A deviation, in the plan. */}
          <span className="text-small text-muted-foreground">Ends {timeIN(sent.ends)}</span>
          <span className="text-small text-muted-foreground">Send it on WhatsApp or in person. Never by email.</span>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" busy={busy === 'allow'} disabled={busy === 'stop'} onClick={doAllow}>Allow passkey</Button>
          <Button size="sm" variant="secondary" busy={busy === 'stop'} disabled={busy === 'allow'} onClick={doStop}>Stop request</Button>
        </div>
      )}
    </div>
  )
}
