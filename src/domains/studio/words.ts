// =============================================================================
// FILE: src/domains/studio/words.ts — WHAT THE CHAT SAYS FOR A TURN (states mockup docs/mockups/2026-11-22-studio-runtime-
// states.html, approved 2026-11-23: states 2–6 and 9). A tool's work line, done and running ("Read the brand",
// "Checking the colours"); a turn's state from its timestamps (src/domains/studio/turn.ts); a refused Send in words
// (state 6). Limits are words, never money (call 1). Pure.
// =============================================================================

import type { ToolName } from './tools'

export const WORK_WORDS: Record<ToolName, { done: string; running: string }> = {
  store_facts: { done: 'Read the brand', running: 'Reading the brand' },
  tokens_propose: { done: 'Checked the colours', running: 'Checking the colours' },
  logo_propose: { done: 'Checked the logo', running: 'Checking the logo' },
  preview_build: { done: 'Asked for a preview', running: 'Asking for a preview' },
}

export const STUDIO_WORDS = {
  closedTitle: 'Studio isn’t open yet',
  closedLine: 'Frrata is testing it on one store.',
  closedAction: 'Open Clients',
  empty: 'No requests yet',
  working: 'Working · you can still type',
  paused: { title: 'This request reached its limit', line: 'Nothing more ran. What’s done is kept.', action: 'Continue request' },
  day: { title: 'Studio reached today’s limit', line: 'Ask again from 12:00 am.' },
  failed: { title: 'We couldn’t finish this request', line: 'Nothing was changed.', action: 'Try again' },
  previewTitle: 'Store preview',
  previewTag: 'Drafts included',
  noCode: { title: 'No code yet', line: 'Code shows here once websites are hosted.' },
  noChecks: { title: 'No checks yet', line: 'Checks run when a version is built.' },
} as const

/** What the preview's Try again sends to the agent (a constant of its own: the page's first load takes only this). */
export const PREVIEW_AGAIN = 'Build the preview again'

/** No dollar rate for today: Studio starts no turn until a master admin types one (the Credits and billing page says the same). */
export const RATE_PAUSED = 'Studio is paused. Try again later.'

/** A refused Send, as the composer says it (state 6); null: the chat shows it another way, or nothing to say. */
export function refusedWords(why: string, ask: string | null = null, noLink = false): string | null {
  switch (why) {
    case 'sessions': return 'Three requests are running. Send this when one finishes.'
    case 'person_day':
    case 'platform_day': return 'Studio reached today’s limit. Ask again from 12:00 am.'
    case 'turn_open': return 'The agent is still working. Send this when it finishes.'
    case 'limit': return 'You sent 60 requests this hour. Ask again in an hour.'
    case 'busy': return 'That didn’t go through. Try again.'
    case 'input': return 'Type a request.'
    case 'closed': return 'Studio isn’t open yet.'
    // Credits (V3b K3): the Credits and billing page's own words (its actions' SAYS). `ask`: the partner owner's first name
    // when the person can't buy or raise (a Lead, § 3 of the 2026-11-24 page); the owner reads the line and a button.
    // A rate clears only when a master admin types one, the owner chose "Try again later" (2026-11-29, Deviations).
    case 'rate': return RATE_PAUSED
    case 'studio_day': return 'Studio is busy today. Try again tomorrow.'
    case 'credits_day': return 'You’ve used 300 credits today. Try again tomorrow.'
    case 'client_budget': return noLink ? 'This client’s budget is used up. Raise it in Credits and billing.' : ask ? `This client’s budget is used up. Ask ${ask} to raise it.` : 'This client’s budget is used up.'
    case 'balance': return ask ? `Not enough credits. Ask ${ask} to buy credits.` : 'Not enough credits. Buy credits to continue.'
    default: return null // start, send, budget, error: the turn's own card (state 5)
  }
}
