// =============================================================================
// FILE: src/domains/auth/gate-state.ts — what a passkey gate needs to know, for staff and partner people alike
// (app_staff_state, app_partner_pk_state). Read by the server (the stores) and the gates (impact review: one type, not
// a server import from components). `opensAt`: a partner owner's recovery can be approved only from then (24 hours).
// =============================================================================

/** Where one of the person's passkeys is saved (screen 2 of passkeys, simpler): names and dates, never key material. */
export type SavedPasskey = { name: string; createdAt: string; lastUsedAt: string | null }

export type GateState = {
  passkeys: number
  /** Their passkeys, last used first (drizzle/0183). Absent before that migration. */
  saved?: SavedPasskey[]
  request: { expiresAt: string; approved: boolean; approvedUntil: string; approvedBy: string | null; opensAt?: string | null } | null
}

/** The partner gate's state (app_partner_pk_state): the person's role, and whether the owner declined the request. */
export type PartnerGate = GateState & { role: 'owner' | 'lead' | 'builder'; request: (NonNullable<GateState['request']> & { declined?: boolean }) | null
  /** The first passkey may be saved now, with no approval (passkeys, simpler P2a; drizzle/0184). */
  first?: boolean
  /** The person's only passkey, saved in the last 15 minutes by another browser (screen 6a, "That wasn't me"). */
  fresh?: { name: string; createdAt: string } | null }
