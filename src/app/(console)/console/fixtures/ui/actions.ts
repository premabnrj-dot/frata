'use server'

import { ANY_MEMBER } from '@/lib/auth/require-member'
import { asMember } from '@/lib/auth/as-member'
import { E2E_FIXTURES } from '@/lib/env'
import type { ActionResult } from '@/components/ui/action-form'
import { rerender } from '@/lib/rerender'

/** TEST-ONLY (../transition): an action that writes nothing and redraws the page in its reply, as every console write
 *  does (rerender), for the transition probe (speed plan 1·6, e2e/flows/92-transition-probe.mjs). `fail` answers a
 *  refusal, as a write that is refused does (no redraw). */
export async function fixtureRedraw(fail = false): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!E2E_FIXTURES) return { ok: false, error: 'Not here.' }
  const r = await asMember(ANY_MEMBER, { action: 'fixture.redraw' }, async () => null)
  if (!r.ok) return { ok: false, error: r.error }
  if (fail) return { ok: false, error: 'Only a manager can do that.' }
  rerender()
  return { ok: true }
}

// TEST-ONLY (see page.tsx): the ActionForm's three answers for e2e/flows/30-primitives.mjs. Refuses outside the e2e
// stack, and anyone not signed in, like the page. Writes nothing.
export async function fixtureSave(form: FormData): Promise<ActionResult> {
  if (!E2E_FIXTURES) return { error: 'Not here.' }
  const name = String(form.get('shop') ?? '').trim()
  const r = await asMember(ANY_MEMBER, { action: 'fixture.rename' }, async () => name)
  if (!r.ok) return { error: r.error }
  if (name === 'taken') return { fields: { shop: 'That name is taken.' } }
  if (name === 'refuse') return { error: 'Only a manager can rename a store.' }
  return { ok: `Renamed to ${name}.` }
}
