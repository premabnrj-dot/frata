'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Section } from '@/components/layout/section'
import type { PasskeyEndpoint } from './passkey-client'
import type { GateState } from './types'
import { ConfirmSteps } from './confirm-steps'
import { RequestSteps } from './request-steps'

// =============================================================================
// FILE: src/components/passkeys/passkey-gate.tsx — what Admin (and the partner workspace, T1b) shows instead of any
// page until this browser session has passed a passkey check (mockup https://claude.ai/artifact/Xng3BV15YZpDQi9MoYLGsZ).
// Confirm with a passkey (screens 1–3 of passkeys, simpler: ConfirmSteps, shared with the partner gate); with none, ask for one (a code someone else types to approve) and, once approved, add it on
// this browser. A failure is an error toast (§ Feedback 1): the layout wraps the gate in its own calm Toaster.
// =============================================================================

function Key() {
  return (
    <span className="grid size-11 place-items-center rounded-lg bg-muted" aria-hidden="true">
      <svg viewBox="0 0 24 24" className="size-6 fill-none stroke-current" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="12" r="4" /><path d="M12 12h9M18 12v3M21 12v2" /></svg>
    </span>
  )
}

export function PasskeyGate({ email, state, signOut, endpoint = '/admin/passkey' }: {
  email: string; state: GateState | null; signOut: React.ReactNode; endpoint?: PasskeyEndpoint
}) {
  const router = useRouter()
  const [asking, setAsking] = useState(false)
  const [mine, setMine] = useState(false)
  const [back, setBack] = useState(false)
  const request = state?.request ?? null
  const open = !!request && !request.declined && !request.ended
  const requesting = !!state && !mine && (state.passkeys === 0 || asking || open || request?.ended === 'twice' || request?.ended === 'stopped')

  let body: React.ReactNode
  if (!state) {
    body = <><h1 className="text-xl font-semibold">Sign in again</h1></>
  } else if (requesting) {
    // Passkeys, simpler screens 6b, 7–10: another master admin allows it and sends a code; no call.
    body = <RequestSteps endpoint={endpoint} who="another master admin" codeFrom="Code from a master admin" request={request}
      firstTime={state.passkeys === 0} headingClass="text-xl font-semibold"
      onUseMine={state.passkeys > 0 ? () => { setAsking(false); setMine(true); setBack(true) } : undefined} />
  } else {
    body = <ConfirmSteps endpoint={endpoint} canSave={state.passkeys < 10} headingClass="text-xl font-semibold" tile={false} focusOnMount={back} saved={state.saved ?? []}
      onDone={() => router.refresh()} onAsk={() => { setAsking(true); setMine(false) }} />
  }
  return (
    <main data-shell data-neel="" className="grid min-h-dvh place-items-center p-6">
      <Section className="grid w-full max-w-sm gap-4">
        <Key />
        {body}
        <p className="font-num text-sm text-muted-foreground">{email}</p>
        {signOut}
      </Section>
    </main>
  )
}

/** Admin's name for it (src/app/(admin)/admin/layout.tsx). */
export const StaffGate = (p: { email: string; state: GateState | null; signOut: React.ReactNode }) => <PasskeyGate {...p} />
