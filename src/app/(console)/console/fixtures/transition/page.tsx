import { randomUUID } from 'node:crypto'
import { notFound } from 'next/navigation'
import { ANY_MEMBER, requireMember } from '@/lib/auth/require-member'
import { E2E_FIXTURES } from '@/lib/env'
import { fixtureRedraw } from '../ui/actions'
import { Probe } from './probe'

// TEST-ONLY: the transition probe (speed plan 1·6) for e2e/flows/92-transition-probe.mjs — does a React transition around
// a console action that redraws the page always settle on Next 15.5 (frata-gotchas row 70)? A 404 unless the e2e stack
// sets E2E_FIXTURES=1; signed-in members only. Under the real console layout, so the reply is as heavy as a real one.
export const dynamic = 'force-dynamic'

export default async function TransitionProbe() {
  if (!E2E_FIXTURES) notFound()
  const auth = await requireMember(ANY_MEMBER)
  if (!auth.ok) notFound()
  return <Probe drawn={randomUUID()} redraw={fixtureRedraw} />
}
