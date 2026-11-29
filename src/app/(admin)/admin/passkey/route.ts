import { cookies } from 'next/headers'
import { after, NextResponse } from 'next/server'
import { sendStaffNotices } from '@/lib/admin/staff-notices'
import { z } from 'zod'
import { ANY_STAFF, requireStaff } from '@/lib/auth/require-staff'
import { staffProof } from '@/lib/auth/session'
import { passkeySite, staffCookieName, staffCookieSecure } from '@/lib/auth/staff-cookie'
import { partnerCookieName, partnerCookieOptions } from '@/lib/auth/partner-cookie'
import { PASSKEY_BODY_MAX, PasskeyResponse, readCapped } from '@/lib/auth/webauthn'
import {
  addOptions, addVerify, allowRequest, partnerCheckFromStaff, redeemCode, stopRequest, confirmOptions, confirmVerify, removePasskey, requestPasskey, type Result,
} from '@/lib/admin/passkeys'

// =============================================================================
// FILE: src/app/(admin)/admin/passkey/route.ts — the browser's calls for staff passkeys
// (docs/specs/2026-11-12-staff-passkeys.md). Each request: the console host and its exact origin only (this path would
// otherwise answer on every shop domain), 16 kB at most, Zod before anything is read. requireStaff decides who: a
// StaffIdentity (signed in, on staff, no check yet) may only confirm, ask and add; approving and removing need a
// StaffOk checked within 5 minutes. The database holds every other rule (drizzle/0109).
// =============================================================================

// Cost guardrails G·1 (scripts/check-duration.mjs): a route stops at its limit, never Vercel's 300 s.
export const maxDuration = 15

const Body = z.object({
  op: z.enum(['confirm-options', 'confirm-verify', 'add-options', 'add-verify', 'request', 'redeem', 'allow', 'stop', 'remove']),
  response: PasskeyResponse.optional(),
  name: z.string().trim().min(1).max(40).optional(),
  email: z.string().trim().toLowerCase().email().max(200).optional(),
  code: z.string().regex(/^[0-9 ]{6,8}$/).optional(),
  passkeyId: z.string().uuid().optional(),
  requestId: z.uuid().optional(),
})
const MAX = PASSKEY_BODY_MAX
const no = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: { 'cache-control': 'no-store' } })
const send = <T>(r: Result<T>) => (r.ok ? NextResponse.json({ ok: true, value: r.value }, { headers: { 'cache-control': 'no-store' } }) : no(r.error, 409))

export async function POST(request: Request) {
  const site = passkeySite(request.headers.get('host') ?? '')
  if (!site || request.headers.get('origin') !== site.origin) return no('Not here', 403)
  if (Number(request.headers.get('content-length') ?? 0) > MAX) return no('Too large', 413)
  // Read at most MAX bytes even without a content-length (security review L4): the rest is never buffered.
  const text = await readCapped(request, MAX)
  if (text === null) return no('Too large', 413)
  let parsed: z.infer<typeof Body>
  try { parsed = Body.parse(JSON.parse(text)) } catch { return no('Bad request') }

  const staff = await requireStaff(ANY_STAFF)
  const identity = staff.ok ? staff : staff.reason === 'needs_passkey' ? staff.identity : null
  if (!identity) return no(staff.ok ? '' : staff.message, 403)
  const proof = staff.ok ? await staffProof(staff.userId) : null

  // A change that queued security emails (approve, add, remove) sends them after the response, not at the next drain.
  if (parsed.op === 'allow' || parsed.op === 'add-verify' || parsed.op === 'remove') after(() => sendStaffNotices().then(() => undefined, () => undefined))
  switch (parsed.op) {
    case 'confirm-options': return send(await confirmOptions(identity, site))
    case 'confirm-verify': {
      if (!parsed.response) return no('Bad request')
      const r = await confirmVerify(identity, parsed.response as never, site)
      if (!r.ok) return no(r.error, 409)
      const jar = await cookies()
      jar.set(staffCookieName(), r.value, { httpOnly: true, secure: staffCookieSecure(), sameSite: 'strict', path: '/', maxAge: 12 * 3600 })
      // Passkeys, simpler P1: one staff check, the partner check too (one way; staff and partner Studio in one prompt).
      const partner = await partnerCheckFromStaff(identity, r.value)
      if (partner) jar.set(partnerCookieName(), partner, partnerCookieOptions())
      return NextResponse.json({ ok: true }, { headers: { 'cache-control': 'no-store' } })
    }
    case 'add-options': return send(await addOptions(identity, proof, site))
    case 'add-verify': {
      if (!parsed.response || !parsed.name) return no('Bad request')
      return send(await addVerify(identity, proof, parsed.response as never, parsed.name, site))
    }
    case 'request': return send(await requestPasskey(identity))
    case 'redeem': {
      if (!parsed.code) return no('Bad request')
      return send(await redeemCode(identity, parsed.code))
    }
    case 'allow': {
      if (!staff.ok || !proof || !parsed.email || !parsed.requestId) return no(staff.ok ? 'Bad request' : 'Confirm it\'s you first', staff.ok ? 400 : 403)
      return send(await allowRequest(staff, proof, parsed.email, parsed.requestId))
    }
    case 'stop': {
      if (!staff.ok || !proof || !parsed.email) return no(staff.ok ? 'Bad request' : 'Confirm it\'s you first', staff.ok ? 400 : 403)
      return send(await stopRequest(staff, proof, parsed.email))
    }
    case 'remove': {
      if (!staff.ok || !proof || !parsed.passkeyId) return no(staff.ok ? 'Bad request' : 'Confirm it\'s you first', staff.ok ? 400 : 403)
      return send(await removePasskey(staff, proof, parsed.passkeyId))
    }
  }
}
