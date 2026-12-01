#!/usr/bin/env node
// =============================================================================
// FILE: scripts/check-speed.mjs — `npm run check:speed`: the speed plan's deterministic budgets (0·6).
//
// Fails when a page or an action runs more statements, more tenant transactions or more Auth-server calls than its pin in
// scripts/speed-pins.json, when a measured page or action has no pin, or when a pinned one was not measured. Times are
// reported by `npm run speed`, never gated (CI noise). It reads e2e/.out/speed.json, which only `npm run speed` writes (it needs
// the e2e stack and its Postgres statement log), so it is NOT in `npm run gates`: `npm run speed` runs it at its end, and
// `npm run check:speed` re-judges the last run. A pin is lowered with `npm run speed -- --write-pins` after a change that
// meant to; a number above its pin is a regression to fix, not a pin to raise (a raise needs the reason in the commit).
// =============================================================================
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const ROOT = new URL('../', import.meta.url).pathname
export const PINS = `${ROOT}scripts/speed-pins.json`
export const RUN = `${ROOT}e2e/.out/speed.json`
/** What is pinned, per page and per action. */
export const FIELDS = ['stmts', 'tx', 'auth']
const LABEL = { stmts: 'statements', tx: 'transactions', auth: 'Auth calls' }

export const loadPins = () => (existsSync(PINS) ? JSON.parse(readFileSync(PINS, 'utf8')) : { pages: {}, actions: {} })

/** The pins a run would write: the largest of its repeats, so a request that varies by one never flakes the gate. */
export function writePins(speed) {
  const pick = (rows) => Object.fromEntries(Object.entries(rows).filter(([, r]) => !r.err).map(([k, r]) => [k, Object.fromEntries(FIELDS.map((f) => [f, r[f]]))]))
  const old = loadPins()
  const pins = {
    note: 'Deterministic speed budgets (speed plan 0·6): per page (one warm document request) and per action, the most statements, tenant transactions (BEGINs) and Auth-server calls allowed. Written by `npm run speed -- --write-pins`; judged by `npm run check:speed`. Lower on purpose, never raise to get green.',
    measured: { commit: speed.meta.commit, date: speed.meta.date.slice(0, 10), dataset: speed.meta.dataset },
    // A section the run did not measure keeps its pins.
    pages: Object.keys(speed.pages ?? {}).length ? pick(speed.pages) : old.pages ?? {},
    actions: Object.keys(speed.actions ?? {}).length ? pick(speed.actions) : old.actions ?? {},
  }
  writeFileSync(PINS, JSON.stringify(pins, null, 1) + '\n')
  return pins
}

/** `{ failed, lines }`: every number over its pin, every unpinned or unmeasured row, and (as a note) every number now under. */
export function compare(speed, pins) {
  const bad = [], notes = []
  for (const kind of ['pages', 'actions']) {
    const run = speed[kind] ?? {}, pinned = pins[kind] ?? {}
    // A section the run did not measure (--only, --quick) is not judged.
    if (!Object.keys(run).length) continue
    for (const [k, r] of Object.entries(run)) {
      if (r.err) { bad.push(`${kind.slice(0, -1)} "${k}" was not measured: ${r.err}`); continue }
      const p = pinned[k]
      if (!p) { bad.push(`${kind.slice(0, -1)} "${k}" has no pin: run \`npm run speed -- --write-pins\` and commit scripts/speed-pins.json`); continue }
      for (const f of FIELDS) {
        if (r[f] > p[f]) bad.push(`${kind.slice(0, -1)} "${k}": ${r[f]} ${LABEL[f]}, pinned ${p[f]}`)
        else if (r[f] < p[f]) notes.push(`${k}: ${LABEL[f]} ${r[f]} under its pin ${p[f]}`)
      }
    }
    for (const k of Object.keys(pinned)) if (!(k in run)) bad.push(`${kind.slice(0, -1)} "${k}" is pinned but was not measured`)
  }
  const lines = bad.length ? ['', 'check:speed FAILED — over a pin (statements, transactions, Auth calls; times are never gated):', ...bad.map((b) => '  ' + b)]
    : ['', `check:speed ok — ${Object.keys(speed.pages ?? {}).length} pages and ${Object.keys(speed.actions ?? {}).length} actions within their pins.`]
  if (!bad.length && notes.length) lines.push(`  ${notes.length} number(s) now under their pin (lower the pin: npm run speed -- --write-pins): ${notes.slice(0, 6).join('; ')}${notes.length > 6 ? '; …' : ''}`)
  return { failed: bad.length > 0, lines }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!existsSync(RUN)) { console.error('check:speed: e2e/.out/speed.json is missing. Run `npm run speed` (it boots the e2e stack, measures, then runs this check).'); process.exit(1) }
  const v = compare(JSON.parse(readFileSync(RUN, 'utf8')), loadPins())
  console.log(v.lines.join('\n'))
  process.exit(v.failed ? 1 : 0)
}
