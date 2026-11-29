'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { FIELD } from '@/components/ui/field'
import { deviceLabel } from '@/domains/partners/passkeys'
import { dateTimeIN, momentIN } from '@/lib/format-date'
import type { GateRequest } from '@/domains/auth/gate-state'
import { passkeyClient, type PasskeyEndpoint } from './passkey-client'
import { PasskeyTile } from './partner-frame'
import { rememberSaved } from './passkey-saved'

// =============================================================================
// FILE: src/components/passkeys/request-steps.tsx — asking a person for a passkey, with no call (passkeys, simpler P2b;
// mockup https://claude.ai/artifact/85e3WTLUVDFYjMnJYC2JG4 screens 6, 6b, 7–10). The same in Frrata Admin's gate (another
// master admin allows) and the partner gate (the owner allows a Lead or Builder; Frrata allows an owner).
//   ask      Ask {who} for a new passkey · Send request · Use my passkey
//   waiting  Waiting for {who} · Code from {who} · Save passkey (the code, then the device's prompt) · Asked · Or save one
//   twice    Someone else also asked · Send request          (a second browser asked: both requests ended)
//   self     Waited 24 hours · Save a passkey · Save passkey  (a Lead or Builder alone; the database decides)
//   stopped  {Who} stopped this request · Ask {who} again
// The approver's code is typed here, on the browser that asked; nothing is read aloud and nobody calls.
// =============================================================================

const SAVE_FAILED = 'We couldn’t finish that. Nothing was changed. Try again.'

export function RequestSteps({ endpoint, who, codeFrom, request, firstTime, joinedLine = false, onUseMine, headingClass, remember = false }: {
  endpoint: PasskeyEndpoint
  /** Who allows it, in a sentence: "Pia", "Frrata", "another master admin". */
  who: string
  /** The field's label: "Code from Pia". */
  codeFrom: string
  request: GateRequest | null
  /** No passkey yet: "Ask {who} for your first passkey". */
  firstTime: boolean
  /** Screen 6: a partner person whose first-passkey window closed. */
  joinedLine?: boolean
  /** Back to "Confirm it's you" (only for someone who still has a passkey). */
  onUseMine?: () => void
  headingClass: string
  /** The partner workspace says "Passkey saved to …" on the page that opens. */
  remember?: boolean
}) {
  const { addPasskey, call } = passkeyClient(endpoint)
  const router = useRouter()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState('')
  const [now, setNow] = useState<number | null>(null)
  const open = !!request && !request.declined && !request.ended
  const step = request?.ended === 'twice' ? 'twice' : request?.ended === 'stopped' ? 'stopped'
    : open && request.approved ? 'approved' : open && request.selfAt && now !== null && new Date(request.selfAt).getTime() <= now ? 'self'
    : open ? 'waiting' : 'ask'
  // While a request waits, look again every 5 s (a stop or a second request lands on the server) and keep times current.
  useEffect(() => {
    setNow(Date.now()) // clock-ok: after mount
    if (step !== 'waiting') return
    const t = setInterval(() => { router.refresh(); setNow(Date.now()) }, 5000) // clock-ok: a timer
    return () => clearInterval(t)
  }, [step, router])
  const head = useRef<HTMLHeadingElement>(null)
  const first = useRef(true)
  useEffect(() => { if (first.current) { first.current = false; return } head.current?.focus() }, [step])
  const heading = (text: string) => <h1 ref={head} tabIndex={-1} className={`${headingClass} outline-none`}>{text}</h1>

  const ask = async () => {
    setBusy(true); toast.dismiss()
    const r = await call('request')
    setBusy(false)
    if (!r.ok) toast.error(r.error); else router.refresh()
  }
  const save = async (withCode: boolean) => {
    setBusy(true); toast.dismiss()
    if (withCode) {
      const v = await call<boolean>('redeem', { code })
      if (!v.ok || v.value !== true) { setBusy(false); toast.error(v.ok ? 'That code doesn’t match. Check it, or ask again.' : v.error); return }
    }
    const r = await addPasskey(deviceLabel(navigator.userAgent) ?? 'My passkey')
    setBusy(false)
    if (!r.ok) { toast.error(r.error ?? SAVE_FAILED); router.refresh(); return }
    if (remember) rememberSaved(r.value?.name ?? '')
    router.refresh()
  }
  const Who = who.charAt(0).toUpperCase() + who.slice(1)

  if (step === 'twice') return (
    <>
      {heading('Someone else also asked')}
      <p className="text-sm text-muted-foreground">Both requests ended. Tell {who}, then ask again.</p>
      <Button size="lg" busy={busy} onClick={ask}>Send request</Button>
    </>
  )
  if (step === 'stopped') return (
    <>
      {heading(`${Who} stopped this request`)}
      <Button size="lg" busy={busy} onClick={ask}>{`Ask ${who} again`}</Button>
    </>
  )
  if (step === 'self' || step === 'approved') return (
    <>
      {step === 'self' && <span className="justify-self-start rounded-full bg-ok px-2.5 py-0.5 text-small font-medium text-ok-text">Waited 24 hours</span>}
      <PasskeyTile />
      {heading('Save a passkey')}
      <Button size="lg" busy={busy} onClick={() => save(false)}>Save passkey</Button>
    </>
  )
  if (step === 'waiting') return (
    <>
      {heading(`Waiting for ${who}`)}
      <label className="grid gap-1.5 text-sm font-medium">{codeFrom}
        <input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          className={`${FIELD} text-center font-mono text-title tracking-widest`} />
      </label>
      <Button size="lg" busy={busy} reason={/^\d{6}$/.test(code) ? undefined : 'Type the 6-digit code'} onClick={() => save(true)}>Save passkey</Button>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
        {request?.createdAt && <><dt className="text-muted-foreground">Asked</dt><dd className="font-num">{now === null ? '' : momentIN(request.createdAt, new Date(now))}</dd></>}
        {request?.selfAt && <><dt className="text-muted-foreground">Or save one</dt><dd className="font-num">{dateTimeIN(new Date(request.selfAt))}</dd></>}
      </dl>
      {onUseMine && <Button variant="link" className="justify-self-start" onClick={onUseMine}>Use my passkey</Button>}
    </>
  )
  return (
    <>
      {heading(firstTime ? `Ask ${who} for your first passkey` : `Ask ${who} for a new passkey`)}
      {joinedLine && <p className="text-sm text-muted-foreground">You joined more than 7 days ago.</p>}
      <Button size="lg" busy={busy} onClick={ask}>Send request</Button>
      {onUseMine && <Button variant="link" className="justify-self-start" onClick={onUseMine}>Use my passkey</Button>}
    </>
  )
}
