'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { useToast } from '@/components/ui/toast'
import { RequestCard } from '@/components/passkeys/request-card'
import { confirmPasskey } from '@/components/passkeys/passkey-client'
import { settle } from '@/lib/settle'
import type { OwnerPasskeys } from '@/lib/admin/partner-passkeys'
import { allowOwnerPasskeyAction, deleteOwnerPasskeysAction, stopOwnerPasskeyAction } from './actions'

/**
 * Admin › Partners › the owner's passkeys (T1b; partner sign-in mockup screens 12, 21): Frrata approves a partner
 * owner's first or lost passkey. Allow passkey shows a code to send. Each step confirms your own passkey first.
 */
export function OwnerPasskeysPanel({ partnerId, s, admin }: { partnerId: string; s: NonNullable<OwnerPasskeys>; admin: boolean }) {
  const router = useRouter()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const r = s.request
  /** `inDialog`: a refusal goes to the dialog's error line (a toast would sit behind it); otherwise a toast. */
  const run = async (fn: () => Promise<{ ok: true; text: string } | { ok: false; error: string }>, done: () => void, inDialog = false) => {
    setBusy(true); toast.dismiss(); setError(null)
    const c = await confirmPasskey()
    const res = c.ok ? await fn() : c
    setBusy(false)
    if (!res.ok) return inDialog ? setError(res.error) : toast.error(res.error)
    done(); toast.ok(res.text); settle(router)
  }
  return (
    <div className="space-y-2 border-t border-border pt-4 text-sm">
      <h3 className="font-semibold">Partner owner’s passkeys</h3>
      <p className="text-muted-foreground">{s.owner} · {s.passkeys} {s.passkeys === 1 ? 'passkey' : 'passkeys'}</p>
      {r && !r.approved && (
        <div className="rounded-lg border border-border p-3">
          {admin
            ? <RequestCard who={s.owner} first={s.owner.split('@')[0] ?? s.owner} createdAt={r.createdAt} device={r.device} city={r.city} allowedUntil={r.allowedUntil} title="Asked for a new passkey" asked="Waiting"
                allow={async () => { const c = await confirmPasskey(); if (!c.ok) return c; const a = await allowOwnerPasskeyAction({ id: partnerId, requestId: r.id }); return a.ok ? { ok: true as const, value: { code: a.code } } : a }}
                stop={async () => { const c = await confirmPasskey(); if (!c.ok) return c; const a = await stopOwnerPasskeyAction({ id: partnerId }); return a.ok ? { ok: true as const } : a }}
                onDone={() => settle(router)} />
            : <div className="flex flex-wrap items-center gap-2"><span className="font-medium">Asked for a new passkey</span><Badge tone="warn">Waiting</Badge></div>}
        </div>
      )}
      {admin && s.passkeys > 0 && (
        <>
          <Button variant="danger" size="sm" onClick={() => { setError(null); setOpen(true) }}>Delete passkeys</Button>
          <Dialog open={open} onClose={() => setOpen(false)} title={`Delete ${s.passkeys === 1 ? 'the passkey' : `${s.passkeys} passkeys`} for ${s.owner}?`} error={error}
            description="They’re signed out everywhere. Frrata must approve their next passkey."
            actions={<>
              <Button variant="secondary" data-autofocus onClick={() => setOpen(false)}>{s.passkeys === 1 ? 'Keep it' : 'Keep them'}</Button>
              <Button variant="destructive" busy={busy} onClick={() => run(() => deleteOwnerPasskeysAction({ id: partnerId }), () => setOpen(false), true)}>{s.passkeys === 1 ? 'Delete passkey' : `Delete ${s.passkeys} passkeys`}</Button>
            </>} />
        </>
      )}
    </div>
  )
}
