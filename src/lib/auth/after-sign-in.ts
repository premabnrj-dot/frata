import 'server-only'
import { partnerStatus, routeAfterSignIn, type SignInDestination } from '@/domains/access/route-after-sign-in'
import { claimInvites } from '@/lib/db/platform'
import { accessOf } from './session'
import { myHandovers, myPartner, myPartnerInvites } from '@/lib/db/partners'
import { errName } from '@/lib/log'

/**
 * After a person signs in — by the email link or by its 6-digit code: claim
 * their invites (confirmed email only, in SQL; a handover of a partner-built
 * store is NOT claimed, it waits for Accept), then say where they go. One
 * function, so both ways in behave the same. The access read is the new session's own (accessOf: the cookie
 * verifyOtp just set, its session live in the database), never one without a session (security review 2026-11-29 H1).
 */
export async function destinationAfterSignIn(userId: string): Promise<SignInDestination> {
  try {
    await claimInvites(userId)
    const [access, partner, handovers, teamInvites] = await Promise.all([accessOf(userId), myPartner(userId), myHandovers(userId), myPartnerInvites(userId)])
    return routeAfterSignIn({ isStaff: access.staffRole !== null, storeCount: access.memberships.length, handovers: handovers.length, teamInvites: teamInvites.length, partner: partnerStatus(partner) })
  } catch (err) {
    console.error('[destinationAfterSignIn]', errName(err))
    return '/console'
  }
}
