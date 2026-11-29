'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Button, button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { momentIN } from '@/lib/format-date'
import { deviceLabel } from '@/domains/partners/passkeys'
import type { SavedPasskey } from '@/domains/auth/gate-state'
import { passkeyClient } from './passkey-client'
import { JoinSteps, PasskeyTile } from './partner-frame'
import { ConfirmSteps } from './confirm-steps'
import { RequestSteps } from './request-steps'
import { rememberSaved } from './passkey-saved'
import type { PartnerGate } from './types'

// =============================================================================
// FILE: src/components/passkeys/partner-gate.tsx — what a partner person sees instead of the workspace until this browser
// session passes a passkey check (passkeys, simpler; mockup https://claude.ai/artifact/85e3WTLUVDFYjMnJYC2JG4). No call
// anywhere (owner, 2026-11-23):
//   · with a passkey: Confirm it's you, No passkey on this browser, Save a passkey on this device (ConfirmSteps, shared
//     with Frrata Admin); Frrata staff confirm with their staff passkey, which makes both checks (P1);
//   · the first passkey in its window: Save a passkey, no approval (screen 4; drizzle/0184), or "A passkey was saved for
//     you" when another browser won (screen 6a);
//   · otherwise ask (RequestSteps): the owner allows a Lead or Builder, Frrata allows an owner, with a code they send.
// A failure is an error toast (§ Feedback 1).
// =============================================================================

export type GateProps = {
  state: PartnerGate | null
  /** Who allows a Lead or Builder: the partner owner's first name ("Pia"). */
  ownerName: string
  signOut: React.ReactNode
  /** Frrata staff with a staff passkey (P1): they confirm with it here; the partner ask screens step aside. */
  staff?: { passkeys: number; saved: SavedPasskey[] } | null
}

const { addPasskey, call } = passkeyClient('/partner/passkey')
const TITLE = 'font-display text-title font-semibold'

/** The screen's heading; focus moves here when the screen changes (it takes the ref; React 19 passes it as a prop). */
function Heading({ children, ref }: { children: React.ReactNode; ref: React.Ref<HTMLHeadingElement> }) {
  return <h1 ref={ref} tabIndex={-1} className={`${TITLE} outline-none`}>{children}</h1>
}

export function PartnerGate({ state, ownerName, signOut, staff = null }: GateProps) {
  const router = useRouter()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => { setNow(Date.now()) }, []) // clock-ok: after mount
  // "Ask for a new passkey" from screen 2; "Use my passkey" from an ask screen (back to Confirm it's you).
  const [asking, setAsking] = useState(false)
  const [back, setBack] = useState(false)
  const [mine, setMine] = useState(false)
  // "It was me" on screen 6a: the passkey another browser just saved is theirs.
  const [itWasMe, setItWasMe] = useState(false)
  const owner = state?.role === 'owner'
  const firstTime = (state?.passkeys ?? 0) === 0
  const request = state?.request ?? null
  const open = !!request && !request.declined && !request.ended
  const firstNow = !!state?.first && firstTime && !staff
  const fresh = !itWasMe && !staff && state?.fresh ? state.fresh : null
  const requesting = !!state && !staff && !firstNow && !fresh && !mine
    && (firstTime || asking || open || request?.ended === 'twice' || request?.ended === 'stopped')
  const who = owner ? 'Frrata' : ownerName

  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>, then: () => void) => {
    setBusy(true); toast.dismiss()
    const r = await fn()
    setBusy(false)
    if (!r.ok) toast.error(r.error ?? 'We couldn’t finish that. Nothing was changed. Try again.'); else then()
  }
  // Screen 5: the page that opens says it (its own toaster; this gate's is gone after the reload).
  const saveFirst = () => run(async () => {
    const r = await addPasskey(deviceLabel(navigator.userAgent) ?? 'My passkey')
    if (r.ok) rememberSaved(r.value?.name ?? '')
    return r
  }, () => router.refresh())
  const disown = () => run(() => call('disown'), () => router.refresh())

  const phase = !state ? 'again' : fresh ? 'fresh' : firstNow ? 'first' : requesting ? 'request' : 'confirm'
  const head = useRef<HTMLHeadingElement>(null)
  const first = useRef(true)
  useEffect(() => { if (first.current) { first.current = false; return } head.current?.focus() }, [phase])

  let body: React.ReactNode
  if (!state) {
    body = <><Heading ref={head}>Sign in again</Heading>
      <Link href="/partner/sign-in" className={button({ size: 'lg' })}>Sign in</Link></>
  } else if (fresh) {
    // Screen 6a: two browsers raced for the first passkey; this one lost. The passkey is the person's, or it isn't.
    body = (
      <>
        <Heading ref={head}>A passkey was saved for you</Heading>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Saved to</dt><dd>{fresh.name}</dd>
          <dt className="text-muted-foreground">Saved</dt><dd className="font-num">{now === null ? '' : momentIN(fresh.createdAt, new Date(now))}</dd>
        </dl>
        <Button size="lg" busy={busy} onClick={disown}>That wasn’t me</Button>
        <Button variant="link" className="justify-self-start" onClick={() => setItWasMe(true)}>It was me</Button>
      </>
    )
  } else if (firstNow) {
    // Screen 4: the invite (a Lead, a Builder) or Frrata's approval (the owner) is the approval. Nobody calls.
    body = (
      <>
        {!owner && <JoinSteps at={2} />}
        <PasskeyTile />
        <Heading ref={head}>Save a passkey</Heading>
        <p className="text-sm text-muted-foreground">Anyone who can unlock this device can sign in.</p>
        <Button size="lg" busy={busy} onClick={saveFirst}>Save passkey</Button>
      </>
    )
  } else if (requesting) {
    // Screens 6, 7–10: ask, wait for the code, save; or why it ended.
    body = <RequestSteps endpoint="/partner/passkey" who={who} codeFrom={`Code from ${who}`} request={request} firstTime={firstTime && !state.hadPasskey}
      joinedLine={firstTime && !state.hadPasskey} headingClass={TITLE} remember
      onUseMine={firstTime ? undefined : () => { setAsking(false); setMine(true); setBack(true) }} />
  } else {
    // Screens 1–3 (shared with Frrata Admin's gate). A staff person answers with a staff passkey (P1).
    body = staff
      ? <ConfirmSteps endpoint="/admin/passkey" canSave={staff.passkeys < 10} headingClass={TITLE} saved={staff.saved} tag="Staff"
          onDone={() => router.refresh()} onAsk={() => router.push('/admin')} />
      : <ConfirmSteps endpoint="/partner/passkey" canSave={(state.passkeys ?? 0) < 10} headingClass={TITLE} saved={state.saved ?? []} tag="Partner"
          onDone={() => router.refresh()} focusOnMount={back} onAsk={() => { setAsking(true); setMine(false) }} />
  }
  return <>{body}{signOut}</>
}
