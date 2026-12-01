import { after, NextResponse } from 'next/server'
import { requireStudio, studioSite, StudioUnbound } from '@/lib/studio/with-studio'
import { studioChat } from '@/lib/queries/studio'
import { pollAdvance } from '@/lib/studio/sessions'
import { errName } from '@/lib/log'
import { withClaimsOnly } from '@/lib/auth/session'

// Studio's chat poll (plan docs/plans/2026-11-22-v3a-runtime.md § Advance, R7): the person's own chat after a keyset,
// private and never stored; then, after the answer, their own open turn advanced (no id from the request: the turn is
// read under their bind; skipped when an advance read it in the last 5 s). maxDuration 30: an answer send needs 15 s of
// room after a read (the plan's 10 s could never answer a round; Deviations).
export const dynamic = 'force-dynamic'
export const maxDuration = 30

const NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function GET(request: Request) {
  // Read by this page's own script only: a cross-site request (a link elsewhere) neither reads nor advances anything
  // (security review of R7, LOW-3; the advance's lease already skips repeats within 5 s).
  if (request.headers.get('sec-fetch-site') === 'cross-site') return NextResponse.json({ closed: true }, { status: 403, headers: NO_STORE })
  // The person from the token's verified claims (V3b K6 row 4: no Auth round trip each poll; the bind checks the session).
  const auth = await withClaimsOnly(() => requireStudio())
  if (!auth.ok) return NextResponse.json({ closed: true }, { status: 403, headers: NO_STORE })
  const url = new URL(request.url)
  // The tab's own store, compared only (never used): another store now means the person switched in another tab.
  if (url.searchParams.get('store') !== auth.tenantId) return NextResponse.json({ moved: true }, { status: 409, headers: NO_STORE })
  const raw = url.searchParams.get('after')
  const after = raw && /^\d{1,15}$/.test(raw) ? Number(raw) : null
  try {
    // The preview card's builds ride the same poll (V2a 1·10): a read that fails leaves the card as it was.
    const [chat, site] = await Promise.all([studioChat(auth, after), studioSite(auth, new Date()).catch((e) => (console.error('[studio] site', errName(e)), null))])
    // One bind a request (K6 row 4): the open turn read under this bind is the one advanced (its own turn bind re-checks).
    const turn = chat.turn
    if (chat.open && turn && (turn.state === 'running' || turn.state === 'sending')) after_(() => pollAdvance(auth, turn.id))
    return NextResponse.json(site ? { ...chat, site } : chat, { headers: NO_STORE })
  } catch (err) {
    // The database won't bind this person (signed out, removed, unassigned, the switch off): closed, as the door's refusal,
    // and not an error (pen test 2026-11-29, L-1: it answered 503 and logged each such poll as a failure).
    if (err instanceof StudioUnbound) return NextResponse.json({ closed: true }, { status: 403, headers: NO_STORE })
    console.error('[studio] rows', errName(err))
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: NO_STORE })
  }
}

const after_ = (work: () => Promise<void>) => { try { after(work) } catch { /* not in a request */ } }
