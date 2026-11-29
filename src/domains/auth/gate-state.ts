// =============================================================================
// FILE: src/domains/auth/gate-state.ts — what a passkey gate needs to know, for staff and partner people alike
// (app_staff_state, app_partner_pk_state). Read by the server (the stores) and the gates (impact review: one type, not
// a server import from components).
// =============================================================================

/** Where one of the person's passkeys is saved (screen 2 of passkeys, simpler): names and dates, never key material. */
export type SavedPasskey = { name: string; createdAt: string; lastUsedAt: string | null }

export type GateState = {
  passkeys: number
  /** Their passkeys, last used first (drizzle/0185). Absent before that migration. */
  saved?: SavedPasskey[]
  request: GateRequest | null
}

/** This browser's latest passkey request (drizzle/0185, passkeys, simpler P2b). `allowed`: the approver pressed Allow and
 *  sent a code (15 minutes). `ended`: why it ended without a passkey. `selfAt`: when a Lead or Builder may save one alone. */
export type GateRequest = {
  expiresAt: string; createdAt?: string; approved: boolean; approvedUntil: string; approvedBy: string | null; opensAt?: string | null
  allowed?: boolean; declined?: boolean; ended?: 'stopped' | 'twice' | 'checked' | 'release' | null; selfAt?: string | null
}

/** The partner gate's state (app_partner_pk_state): the person's role, and whether the owner declined the request. */
export type PartnerGate = GateState & { role: 'owner' | 'lead' | 'builder'
  /** The first passkey may be saved now, with no approval (passkeys, simpler P2a; drizzle/0185). */
  first?: boolean
  /** This person ever saved a partner passkey (drizzle/0185): asking says 'a new passkey'. */
  hadPasskey?: boolean
  /** The person's only passkey, saved in the last 15 minutes by another browser (screen 6a, "That wasn't me"). */
  fresh?: { name: string; createdAt: string } | null }
