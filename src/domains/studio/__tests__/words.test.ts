import { describe, expect, it } from 'vitest'
import { PREVIEW_AGAIN, RATE_PAUSED, refusedWords, STUDIO_WORDS, WORK_WORDS } from '../words'
import { CHECK_WORDS, PREVIEW_WORDS } from '../preview-words'
import { PREVIEW_ANSWERS, TOOL_NAMES } from '../tools'

// Every string a partner can read in Studio, collected from the word tables (objects, nested, and functions called with a sample).
const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [])
const REFUSALS = ['sessions', 'person_day', 'platform_day', 'turn_open', 'limit', 'busy', 'input', 'closed', 'rate', 'studio_day', 'credits_day', 'client_budget', 'balance', 'start', 'send', 'budget', 'error']
  .flatMap((w) => [refusedWords(w), refusedWords(w, 'Kabir'), refusedWords(w, null, true)]).filter((s): s is string => s !== null)
// The parts of PREVIEW_ANSWERS the agent says to the person word for word: between “ and ”. The rest is for the agent.
const quoted = (s: string) => [...s.matchAll(/“([^”]*)”/g)].map((m) => m[1]!)
const PERSON_ANSWERS = [
  ...Object.values(PREVIEW_ANSWERS).flatMap((a) => (typeof a === 'string' ? quoted(a) : quoted(a('Why it stopped.')))),
]
// Suppliers and our machinery, as whole words: a partner reads none of them (plan 2026-12-04-studio-plan-approve-build 1·1).
const BANNED = /\b(vercel|github|git|branch(es)?|commits?|repositor(y|ies)|deploy\w*|sessions?|anthropic|starter 0|tar|archives?)\b/i

// What the composer says for each refused Send (states mockup state 6, approved 2026-11-23), and a work line for every tool.
describe('Studio words', () => {
  it('a refusal the composer draws, or null where the turn’s own card says it (state 5)', () => {
    expect(refusedWords('sessions')).toBe('Three requests are running. Send this when one finishes.')
    expect(refusedWords('person_day')).toBe('Studio reached today’s limit. Ask again from 12:00 am.')
    expect(refusedWords('platform_day')).toBe(refusedWords('person_day'))
    for (const w of ['turn_open', 'limit', 'busy', 'input', 'closed']) expect(refusedWords(w)).toMatch(/\.$/)
    // V3b K3: each credit refusal has its words (Credits and billing's own), never a silent Send.
    for (const w of ['rate', 'studio_day', 'credits_day', 'client_budget', 'balance']) expect(refusedWords(w)).toMatch(/\.$/)
    expect(refusedWords('rate')).toBe('Studio is paused. Try again later.')
    expect(refusedWords('balance')).toBe('Not enough credits. Buy credits to continue.')
    expect(refusedWords('balance', 'Kabir')).toBe('Not enough credits. Ask Kabir to buy credits.')
    expect(refusedWords('client_budget', 'Kabir')).toBe('This client’s budget is used up. Ask Kabir to raise it.')
    expect(refusedWords('client_budget', null, true)).toBe('This client’s budget is used up. Raise it in Credits and billing.')
    expect(refusedWords('credits_day', 'Kabir')).toBe(refusedWords('credits_day'))
    for (const w of ['start', 'send', 'budget', 'error']) expect(refusedWords(w)).toBeNull()
  })
  it('no partner-visible Studio word names a supplier or our machinery', () => {
    const all = [...strings(PREVIEW_WORDS), ...strings(CHECK_WORDS), ...strings(STUDIO_WORDS), ...strings(WORK_WORDS), PREVIEW_AGAIN, RATE_PAUSED, ...REFUSALS, ...PERSON_ANSWERS]
    expect(all.length).toBeGreaterThan(60)
    for (const s of all) expect(s, s).not.toMatch(BANNED)
    // The ban bites: a supplier's name, whole words only.
    expect('Vercel couldn’t build the site.').toMatch(BANNED)
    expect('The git branch.').toMatch(BANNED)
    expect('Starter 0’s file').toMatch(BANNED)
    expect('Started building the guitar.').not.toMatch(BANNED)
  })
  it('the quoted parts of the agent’s answers are found, and the words changed in 1·1 say what is true', () => {
    expect(PERSON_ANSWERS).toContain('A preview is already building. Ask again when it’s ready.')
    expect(PERSON_ANSWERS).toContain('Why it stopped.')
    expect(PREVIEW_WORDS.stop.why.build).toBe('We couldn’t build this version. Your last preview is still up.')
    expect(PREVIEW_WORDS.stop.stale).toBe('We didn’t hear back from this build.')
    expect(PREVIEW_WORDS.stop.action).toBe('Build again')
    expect(STUDIO_WORDS.noCode.line).toBe('Code shows here after the first preview.')
  })
  it('every tool has its done and running line', () => {
    for (const t of TOOL_NAMES) expect(WORK_WORDS[t]).toMatchObject({ done: expect.any(String), running: expect.any(String) })
  })
})
