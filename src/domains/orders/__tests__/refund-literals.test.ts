// A REFUND TIME IS WRITTEN IN ONE PLACE (S5a·0, plan docs/plans/2026-11-29-s5a-policies-and-checkout.md § S5a·2). Two
// facts, never merged: the store's promise of when it sends a refund (its setting) and Razorpay's bank time once a
// refund is sent. S5a·0 pinned the six literals that were spread over src/; S5a·2 moved them into refund-time.ts, so a
// new literal anywhere in src/ fails here. Comment lines are skipped (a gate must not match its own docs).
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = join(__dirname, '..', '..', '..', '..')
const SRC = join(ROOT, 'src')
/** The one home of both refund times once S5a·2 lands. */
const HOME = 'src/domains/orders/refund-time.ts'
const DAYS = /\d+(?:[–-]\d+)? working days/
const NEAR = /refund|back|on its way/i
const COMMENT = /^\s*(\/\/|\*|\/\*)/

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return n === '__tests__' || n === 'node_modules' ? [] : files(p)
    return /\.(ts|tsx|mjs)$/.test(n) ? [p] : []
  })
}

/** Every refund-time literal outside its home: [file, the literal]. */
function refundLiterals(): [string, string][] {
  const out: [string, string][] = []
  for (const f of files(SRC)) {
    const rel = relative(ROOT, f)
    if (rel === HOME) continue
    for (const line of readFileSync(f, 'utf8').split('\n')) {
      if (COMMENT.test(line)) continue
      const m = line.match(DAYS)
      if ((m && NEAR.test(line)) || /within 7 working days/.test(line)) out.push([rel, m?.[0] ?? 'within 7 working days'])
    }
  }
  return out.sort(([a], [b]) => a.localeCompare(b))
}

describe('refund-time literals (S5a·0 pinned six; S5a·2 moved them all to refund-time.ts)', () => {
  it('none outside src/domains/orders/refund-time.ts', () => {
    expect(refundLiterals()).toEqual([])
  })
})
