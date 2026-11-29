'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { useToast } from '@/components/ui/toast'
import { FingerprintIcon } from '@/components/passkeys/partner-frame'
import { RequestCard } from '@/components/passkeys/request-card'
import { freshly, partnerPasskeys } from '@/components/passkeys/fresh'
import { settle } from '@/lib/settle'

// =============================================================================
// Team's passkey actions (passkeys-simpler mockup screens 11, 11a). The owner allows a Lead's or Builder's new passkey
// on the shared approver card and sends them the code it shows; approving and deleting ask for the owner's passkey
// first when the last check is over 5 minutes old (freshly; stopping needs none). Context comes from the request itself: the device and the city it was asked from.
// =============================================================================

export type Waiting = {
  memberId: string; requestId: string; email: string; role: string; name: string; device: string | null; city: string | null
  createdAt: string; allowedUntil: string | null; selfAt: string | null
}

export function ApprovePasskey({ w }: { w: Waiting }) {
  const router = useRouter()
  return (
    <RequestCard who={w.email} role={w.role} first={w.name} createdAt={w.createdAt} device={w.device} city={w.city}
      allowedUntil={w.allowedUntil} selfAt={w.selfAt}
      allow={() => freshly(() => partnerPasskeys.call<{ code: string; email: string }>('allow', { memberId: w.memberId, requestId: w.requestId }))}
      stop={() => partnerPasskeys.call('decline', { memberId: w.memberId })}
      onDone={() => settle(router)} />
  )
}

/** A lost phone (mockup screens 20, 22): delete every passkey of a Lead and sign them out on every device. */
export function DeletePasskeys({ memberId, name, count }: { memberId: string; name: string; count: number }) {
  const router = useRouter()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const words = count === 1 ? 'passkey' : `${count} passkeys`
  const go = async () => {
    setBusy(true); setError(null)
    const r = await freshly(() => partnerPasskeys.call('remove-all', { memberId }))
    setBusy(false)
    if (!r.ok) return setError(r.error)
    setOpen(false); toast.ok(`Deleted. ${name} is signed out everywhere.`); settle(router)
  }
  return (
    <>
      <Button variant="danger" size="sm" onClick={() => { setError(null); setOpen(true) }}>Delete passkeys</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Delete ${name}’s ${words}?`} error={error}
        actions={<>
          <Button variant="secondary" data-autofocus onClick={() => setOpen(false)}>{count === 1 ? 'Keep it' : 'Keep them'}</Button>
          <Button variant="destructive" busy={busy} onClick={go}><FingerprintIcon />Delete {words}</Button>
        </>} />
    </>
  )
}
