import type { PolicyPage } from './pages'

// =============================================================================
// FILE: src/domains/policies/answers-facts.ts — the half of answers.ts a browser may load: which FAQ answers follow the
// shop's Settings and the question each starts with, without the policy templates (S5a·2: Console › Content's FAQ form
// imported answers.ts for BOUND_QUESTION and shipped every policy page's words; check:storefront-build). answers.ts
// re-exports everything here.
// =============================================================================

export const BOUND = ['cod', 'delivery', 'returns'] as const
export type Bound = (typeof BOUND)[number]
/** The question a bound answer starts with (the owner may reword the question, never the answer). */
export const BOUND_QUESTION: Record<Bound, string> = {
  cod: 'Can I pay on delivery?',
  delivery: 'How fast do you ship?',
  returns: 'Can I return or exchange?',
}
/** The policy each answer comes from. */
export const BOUND_POLICY: Record<Bound, PolicyPage> = { cod: 'shipping', delivery: 'shipping', returns: 'returns' }
