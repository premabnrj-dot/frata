// =============================================================================
// FILE: src/domains/speed/statements.ts — STATEMENTS BETWEEN TWO HOURLY SNAPSHOTS (plan 2026-11-29-speed SP·0 0·7;
// architecture review M4: handle counter resets). pg_stat_statements counts since its last reset; the infra cron keeps
// one snapshot an hour (speed_snapshots) and the page shows the difference. A statement whose calls went DOWN was reset
// (or evicted and seen again): its whole current count is the hour's. A statement new this hour counts whole. Pure.
// =============================================================================

export type StatementCounter = { id: string; role: string; text: string; calls: number; totalMs: number; maxMs: number }
export type StatementDelta = { id: string; role: string; text: string; calls: number; totalMs: number; meanMs: number; maxMs: number }

export function statementDeltas(before: readonly StatementCounter[] | null, now: readonly StatementCounter[], resetSince = false): StatementDelta[] {
  const prev = new Map((before ?? []).map((s) => [`${s.role}:${s.id}`, s]))
  const out: StatementDelta[] = []
  for (const s of now) {
    const p = resetSince ? undefined : prev.get(`${s.role}:${s.id}`)
    const reset = !p || s.calls < p.calls || s.totalMs < p.totalMs
    const calls = reset ? s.calls : s.calls - p.calls
    const totalMs = reset ? s.totalMs : s.totalMs - p.totalMs
    if (calls <= 0) continue
    out.push({ id: s.id, role: s.role, text: s.text, calls, totalMs, meanMs: totalMs / calls, maxMs: s.maxMs })
  }
  return out.sort((a, b) => b.totalMs - a.totalMs)
}
