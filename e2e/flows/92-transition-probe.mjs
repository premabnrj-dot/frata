// =============================================================================
// FLOW: transition-probe — the proof behind the speed plan's 1·6 (docs/plans/2026-11-29-speed.md): frata-gotchas row 70
// says a React transition around a console action (and a refresh) "then never settles" now and then on Next 15.5. If
// that is still true, optimistic rows cannot be useOptimistic (its mark lives only as long as the transition) and must be
// a plain-state overlay cleared by the reply. The test-only page /console/fixtures/transition (404 unless E2E_FIXTURES=1)
// runs a redrawing action in a transition RUNS times each way, under the real console layout:
//   plain    — the action alone (what useOptimistic needs): settled when the reply's new draw shows;
//   refused  — a refusal: settled when the optimistic mark is gone again and the old draw is back;
//   refresh  — the action then router.refresh() inside the transition (the gotcha's own case).
// The counts go to e2e/.out/92-transition-probe.json and the log; a stuck run is counted, never gated (it is a
// probability). First run, 2026-11-30 (lane W, Next 15.5.29): plain 1 of 20 never settled (p50 97 ms, max 370 ms):
// the problem is real, so the queue's optimistic rows are a plain-state overlay cleared by the reply, not useOptimistic.
// =============================================================================
import { writeFileSync } from 'node:fs'
import { CONSOLE, signedIn } from '../lib.mjs'

const RUNS = Number(process.env.PROBE_RUNS ?? 20)

export default {
  name: 'transition-probe',
  async run(t) {
    const ctx = await signedIn(t.browser, 'owner', { viewport: { width: 1280, height: 900 } })
    const p = await ctx.newPage(); p.setDefaultTimeout(15_000); p.on('pageerror', (e) => t.errors.push(e.message))
    const probe = p.locator('[data-probe]')
    const shown = () => probe.getAttribute('data-shown')
    const out = {}
    // One run: click, then wait (10 s at most) for the transition to end with the expected draw. Times in ms.
    const once = async (button, refused) => {
      const before = await shown()
      const t0 = Date.now()
      await p.getByRole('button', { name: button, exact: true }).click()
      const settled = await p.waitForFunction(([b, r]) => {
        const el = document.querySelector('[data-probe]'); const s = el?.getAttribute('data-shown')
        return el?.getAttribute('data-pending') === 'false' && s !== 'marked' && (r ? s === b : s !== b)
      }, [before, refused], { timeout: 10_000 }).then(() => true, () => false)
      return { settled, ms: Date.now() - t0 }
    }
    try {
      await p.goto(CONSOLE + '/console/fixtures/transition')
      await probe.waitFor()
      for (const [how, button, refused] of [['plain', 'Run', false], ['refused', 'Run refused', true], ['refresh', 'Run and refresh', false]]) {
        await t.step(`${how}: ${RUNS} transitions around the action`, async () => {
          const runs = []
          for (let i = 0; i < RUNS; i++) {
            const r = await once(button, refused)
            runs.push(r)
            if (!r.settled) { await p.reload(); await probe.waitFor() } // a stuck transition: start the next run clean
          }
          const ms = runs.filter((r) => r.settled).map((r) => r.ms).sort((a, b) => a - b)
          out[how] = { runs: RUNS, stuck: runs.filter((r) => !r.settled).length, p50: ms[Math.floor(ms.length / 2)] ?? null, max: ms.at(-1) ?? null }
          writeFileSync(t.out('result').replace(/-result\.png$/, '.json'), JSON.stringify(out, null, 1))
          console.log(`  ${how}: ${out[how].stuck} of ${RUNS} never settled; settled p50 ${out[how].p50} ms, max ${out[how].max} ms`)
        })
      }
    } finally {
      await ctx.close()
    }
  },
}
