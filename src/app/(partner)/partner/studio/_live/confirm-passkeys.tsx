'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { STUDIO_CHECKS, type StudioCheck } from './checks'

// Studio's entry state 1b (owner 2026-11-23, docs/mockups/2026-11-23-studio-door.html; passkeys, simpler screen 14, approved
// 2026-11-23): one button, ONE prompt. A staff check also makes the partner check (passkeys, simpler P1, one way;
// drizzle/0185), and Studio is for staff, so the staff route answers both lines. The passkey code loads only when pressed
// (the page's script pin).
export function ConfirmPasskeys({ done }: { done: StudioCheck[] }) {
  const router = useRouter()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const left = STUDIO_CHECKS.filter((c) => !done.includes(c.key))
  const go = async () => {
    setBusy(true); toast.dismiss()
    try {
      const { passkeyClient } = await import('@/components/passkeys/passkey-client')
      const r = await passkeyClient('/admin/passkey').confirmPasskey()
      if (!r.ok) toast.error(r.error) // the lines read Done on refresh
    } catch {
      toast.error('Not confirmed. Try again.')
    } finally {
      router.refresh()
      setBusy(false)
    }
  }
  return left[0] ? <Button size="sm" busy={busy} onClick={go}>Use passkey</Button> : null
}
