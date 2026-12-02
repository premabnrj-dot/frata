// =============================================================================
// FILE: src/domains/studio/steps.ts — THE STUDIO SCREEN'S FIVE STEPS (plan docs/plans/2026-12-02-studio-screen.md; mockup
// docs/mockups/2026-12-02-studio-screen.html `.steps`, owner-approved 2026-12-02): Thinking, Writing, Building, Checking,
// Ready, from the person's last turn and the preview card. Its own file so the steps load with the chat's step row, never
// with the screen's first script (the page's pin). Pure.
// =============================================================================

import type { CardState, PreviewCard } from '@/domains/sites/preview'
import type { TurnState } from './turn'
import { WORK_WORDS } from './words'

export const STEP_WORDS = ['Thinking', 'Writing', 'Building', 'Checking', 'Ready'] as const
export type StepAt = 0 | 1 | 2 | 3 | 4
/** null: running; ok: ready, every check passed; fix: ready with checks to fix; bad: the build did not finish. */
export type StepEnd = null | 'ok' | 'fix' | 'bad'
export type StepCell = { words: string; state: 'done' | 'now' | 'next' | 'ok' | 'fix' | 'bad' }
export type Progress = { at: StepAt; end: StepEnd; cells: StepCell[]; label: string }

/** The facts the steps read: the person's last turn, whether the agent has replied to it, whether it asked for a build,
 *  and the preview card. */
export type ProgressInput = {
  turn: TurnState | null
  replied: boolean
  built: boolean
  card: Pick<PreviewCard, 'state' | 'toFix'> & { shown: { checksPassed: boolean | null } | null }
}

const STOPPED: readonly CardState[] = ['failed', 'stale', 'canceled']

/** Where the last request is, or null to draw no steps (no request, a limit or a failure the chat's own card says, a
 *  request that asked for no build once it ends). */
export function progressOf(p: ProgressInput): Progress | null {
  if (p.turn === 'sending' || p.turn === 'running') return draw(p.replied ? 1 : 0, null, 0)
  if (p.turn !== 'done' || !p.built) return null
  const s = p.card.state
  if (s === 'queued' || s === 'building') return draw(2, null, 0)
  if (STOPPED.includes(s)) return draw(2, 'bad', 0)
  if (s !== 'ready' || !p.card.shown) return null
  const passed = p.card.shown.checksPassed
  if (passed === null) return draw(3, null, 0)
  return passed ? draw(4, 'ok', 0) : draw(4, 'fix', p.card.toFix)
}

/** "1 to fix", or "To fix" when the count is not known (a Builder reads no rows). */
export const fixWords = (n: number) => (n > 0 ? `${n} to fix` : 'To fix')

function draw(at: StepAt, end: StepEnd, toFix: number): Progress {
  const cells = STEP_WORDS.map((w, i): StepCell => {
    if (end === 'bad') return i < at ? { words: w, state: 'done' } : i === at ? { words: 'Failed', state: 'bad' } : { words: w, state: 'next' }
    if (end) return i < 4 ? { words: w, state: 'done' } : { words: end === 'fix' ? fixWords(toFix) : w, state: end }
    return { words: w, state: i < at ? 'done' : i === at ? 'now' : 'next' }
  })
  const label = end === 'ok' ? 'Ready' : end === 'fix' ? `Ready. ${toFix > 0 ? `${toFix} ${toFix === 1 ? 'check' : 'checks'} to fix` : 'Checks to fix'}` : end === 'bad' ? 'Build failed' : STEP_WORDS[at]
  return { at, end, cells, label }
}

/** Whether the turn's work asked for a preview (the one tool that requests a build). */
export const askedBuild = (work: readonly { words: string }[]) =>
  work.some((w) => w.words === WORK_WORDS.preview_build.done || w.words === WORK_WORDS.preview_build.running)

/** Whether an agent line came after the person's last message (Thinking → Writing). */
export function repliedSince(lines: readonly { kind: string; seq: number }[]): boolean {
  let person = -Infinity, agent = -Infinity
  for (const l of lines) { if (l.kind === 'person') person = Math.max(person, l.seq); else if (l.kind === 'agent' || l.kind === 'card') agent = Math.max(agent, l.seq) }
  return agent > person
}

