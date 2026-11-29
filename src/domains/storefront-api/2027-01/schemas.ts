// =============================================================================
// FILE: src/domains/storefront-api/2027-01/schemas.ts
//
// WHAT VERSION 2027-01 ANSWERS (S5a·5): everything 2026-12 answers, by re-export, so the two answer one shape and
// 2026-12's file is never edited for 2027-01 (released-api.test.ts holds 2027-01 to 2026-12). What 2027-01 adds is
// written below, closed as 2026-12's are (check:api): `policies` (S5a·6).
// =============================================================================

import { z } from 'zod'
import { POLICY_KINDS } from '../2026-12/schemas'
import { FACT_KEYS, type PolicyFacts } from '../../policies/render'

export * from '../2026-12/schemas'

// As 2026-12's (its helpers are its own file's, never imported from a released version's internals).
const MAY_GROW = 'New values may appear. Show something sensible for one you don’t know.'
const text = (max: number) => z.string().max(max)
const https = z.string().max(500).regex(/^https:\/\/[a-z0-9.-]+(?:\/[^\s"<>]*)?$/)
const moment = z.string().datetime({ offset: true })

// ── Policies (S5a·6): the store's five policy pages as data, one rendering (policyDoc) with its page and Settings ──────
export const RETURN_KINDS = ['exchange_or_refund', 'exchange_only', 'refund_only', 'none'] as const satisfies readonly PolicyFacts['returnKind'][]
/** The caps the answer holds (the mapper clips to them before the parse; S5a·6, speed review LOW 2). A heading is 60
 *  characters (code points, as own.ts counts them), so up to 120 UTF-16 units: the schema holds the units. */
export const POLICY_CAPS = { policies: 10, sections: 30, paragraphs: 40, runs: 20, text: 20_000, fact: 200, heading: 60, headingUnits: 120, title: 80 } as const

const SKIP = 'Skip a kind you don’t know.'
// One flat union on `kind`, as StorePage's blocks: a site switches on one discriminator.
export const PolicyRun = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('text'), text: text(POLICY_CAPS.text).describe('Plain text. Show it as text, never as HTML. A newline is a line break.') }),
  z.strictObject({ kind: z.literal('fact'), fact: z.enum(FACT_KEYS).describe('Which fact this text is. New values may appear.'), text: text(POLICY_CAPS.fact).describe('The fact as the store’s page shows it. Plain text.') }),
]).describe(SKIP)
export const PolicySection = z.strictObject({
  heading: text(POLICY_CAPS.headingUnits).nullable().describe('The section’s heading. Null when the section has no heading of its own. It is the first part, under the page’s title. Or it continues the section before it.'),
  paragraphs: z.array(z.array(PolicyRun).max(POLICY_CAPS.runs)).max(POLICY_CAPS.paragraphs).describe('Each paragraph is its runs in order. Join their text.'),
})
export const Policy = z.strictObject({
  kind: z.enum(POLICY_KINDS).describe(MAY_GROW),
  title: text(POLICY_CAPS.title).describe('The page’s title, as the store’s page heads it.'),
  url: https.describe('The page on the store’s checkout address.'),
  words: z.enum(['settings', 'own']).describe(`settings follows the store’s facts. own is the owner’s own words. ${MAY_GROW}`),
  updatedAt: moment.nullable().describe('When the owner last changed their own words. Null when the page follows the store’s settings.'),
  sections: z.array(PolicySection).max(POLICY_CAPS.sections),
})
export const ReturnFacts = z.strictObject({
  kind: z.enum(RETURN_KINDS).describe(MAY_GROW),
  days: z.number().int().nonnegative().describe('Days after delivery to ask for a return or exchange.'),
  refundWorkingDays: z.strictObject({ min: z.number().int().positive(), max: z.number().int().positive() }).nullable()
    .describe('Working days the store takes to send a refund once the item is back. Null when it offers no refunds.'),
}).describe('For a returns summary beside a product. Delivery, payOnDelivery and legal are in /k/{key}/shop.')
export const Policies = z.strictObject({
  policies: z.array(Policy).max(POLICY_CAPS.policies),
  returns: ReturnFacts,
}).describe('The store’s policy pages as data. Each follows its settings or the owner’s own words. Show them as text. Link to url for the full page.')
