# Passkeys, simpler: the task plan (lane G)
Status: active (resumed by the owner 2026-11-29: "resume passkey pending plan") · Date: 2026-11-23 · Spec: `docs/specs/2026-11-23-passkeys-simpler.md` · P0 and P1 on the branch.
**Mockup:** https://claude.ai/artifact/85e3WTLUVDFYjMnJYC2JG4 (`docs/mockups/2026-11-23-passkeys-simpler.html`)
**Approved:** owner, 2026-11-23 (mockup version 2; call 8 reversed, the switch stays)
**Review:** security-reviewer FIX THE SPEC (2 high, 5 medium, 2 low; all folded into the spec), 2026-11-23
**Review:** tenancy-auditor FIX BEFORE BUILD (no leak; 4 high, 2 medium, 1 low; all folded in), 2026-11-23
**Review:** architecture-reviewer CHANGES NEEDED (2 blockers, 8 major; all folded in), 2026-11-23
**Review:** words-reviewer 30 lines rewritten in the mockup, 2026-11-23
**Review:** speed-reviewer not run, parked before it was due, 2026-11-23
**Review:** impact-reviewer P0 FIX BEFORE COMMIT (1 medium, test gaps; fixed in 38cb932), 2026-11-23
**Review:** design-system-reviewer P0 FAIL minor (6; fixed or in Deviations), 2026-11-23
**Review:** mockup-parity-reviewer P0 FAIL on one unlisted row (the browser's own sheet; now in Deviations), 2026-11-23

**Paused by the owner, 2026-11-23, then resumed 2026-11-29** ("resume passkey pending plan"). History of the pause: Owner: "for the passkey rework/simplification, please put a pause and park it. it's a long plan. we don't have much tokens budget for it. I would want switch to be live in order to turn it on/off for now. can resume passkey work later?"

Where it stands:
1. On `claude/lane-g-passkeys`: spec, approved mockup (v2), this plan, and P0's code (shared screens 1–3 in `src/components/passkeys/confirm-steps.tsx`, both gates, lazy-loaded gates, staff passkeys named by password manager, the B6 heading fix, tests). Not merged, not released.
2. P0's last verified state: 38cb932 passed e2e 75, 80, 86, 40 (39/39). 475d9a8, cb62d17 and 1f80132 (words fix, plan, lazy gates) pass gates, typecheck and unit tests; their e2e run and the budget measurement were stopped by the pause, so rerun e2e 75 80 86 40 97 and `SHOW_BUDGETS=1 node scripts/check-storefront-build.mjs` first.
3. Next: finish P0's report (owner sees the two Deviations rows), then P1 (the one-way rule, screen 2's list) and P2 (no calls), after merging main.
4. Lane D's passkeys switch control and its migration 0170 land on main first; P1 and P2 take migration numbers after it.
5. While passkeys are off: no prompt or nag anywhere; the 7-day first-passkey window and a Lead's 24-hour wait count only time with passkeys on (spec § C6).

History: parked by the owner earlier on 2026-11-23 ("on passkey, could you please park the plan and just add option in admin to disable passkeys … it's too early for passkeys in the system, let it be just email and password login. I don't understand the need of passkey system … just wish to get started for now"), then approved the same day (below). The mockup and the reviews stay as they are for when this is picked up again.

**Approved** (owner, 2026-11-23, relayed by the orchestrator): "let's finishup the passkey plan, It's approved but along with it also give me option to switch off passkey when I feel so." The mockup (version 2) and the calls as recommended, with **call 8 reversed**: the passkeys-off switch is NOT removed. Lane D builds its control in Frrata Admin (on and off whenever the owner chooses, no forced end) and releases first; P3 here becomes "every screen behaves while the switch is off". Call 5 stands as drawn.

Owner (2026-11-23): "Please simplify the process … remove redundancies." · "there is no calling feature setup, neither
we want one." Lanes: D owns `src/lib/studio` and the Studio page (its files do not change here); C owns partner credits;
F owns chunking and page budgets. Migrations are numbered at merge (`npm run release:check`).

## Regression net first (rule 5), before P0
| Net | What it pins | Verify |
|---|---|---|
| e2e 75-staff-passkeys | staff confirm, ask, allow with a code, add | `npm run e2e -- 75` |
| e2e 80-partner-team | Lead first passkey, lost, owner Allow | `npm run e2e -- 80` |
| e2e 40-partners | Frrata Admin › Partners › Passkeys | `npm run e2e -- 40` |
| e2e 86-builders | a Builder's first passkey | `npm run e2e -- 86` |
| e2e 97-developer | Give key after a staff check | `npm run e2e -- 97` |
| unit `src/domains/auth/__tests__/passkey-door.test.ts` (P2) | who may add a passkey now, and why; 12 hours, 5 minutes | `npx vitest run src/domains/auth` |
| `scripts/verify/tenancy.sql` §§ 79, 81, 82, 88, 91 + new | spec § D proofs | `npm run verify:tenancy` |

## Tasks
| Phase | Task | Files | Verify |
|---|---|---|---|
| P0 | B6 heading bug; one gate body for both surfaces (frames stay); screens 1–3 (screen 2's saved-passkey list waits for P1's migration); staff `nameFor`; Save a passkey on this device for staff; the drawn words | `src/components/passkeys/*`, `src/domains/auth/passkey-door.ts`, `src/lib/admin/passkeys.ts` | `npm test`, `npm run typecheck`, e2e 75 80 |
| P1 | after lane D's switch is on main · migration A: a definer for screen 2's list (names, dates; no key material) before a check; `partner_stepups.staff_stepup_id`, nullable `passkey_id`, one-of CHECK, index; definer `app_partner_pk_from_staff` (frata_admin only); credential ids unique across both tables; staff confirm writes both rows; /partner sends a staff person to the staff check | `drizzle/<n>_*.sql`, `src/lib/admin/passkeys.ts`, `src/app/(partner)/partner/passkey/route.ts`, `src/lib/auth/require-partner.ts` | `npm run verify:tenancy`, e2e 75 80 86 97, Studio fixture test |
| P2 | migration B: first passkey rules (by user, lock, 7 days from accept/approval or release, one only, That wasn't me); request with Allow + approver's code; one open request; Lead self-serve 24 h from `sent_at`; Stop request (POST after a check); close open requests and email; `PasskeyRequestCard` in Team, Frrata Admin › Staff, Frrata Admin › Partners; retire `ReadCode`, the Approval step, the call question; email words | `drizzle/<n>_*.sql`, `src/lib/db/partner-passkeys.ts`, `src/lib/admin/partner-passkeys.ts`, `src/lib/admin/passkeys.ts`, `src/components/passkeys/*`, `src/app/(partner)/partner/(workspace)/team/*`, `src/app/(admin)/admin/{staff,partners}/*`, `src/domains/email/staff-security.ts`, `src/lib/admin/staff-notices.ts`, `src/app/join/page.tsx` | `npm test`, `npm run verify:tenancy`, e2e 40 75 80 86 |
| P3 | no removal (call 8 reversed): the switch's off state in every screen and rule here; 7-day and 24-hour clocks count only time with passkeys on | `src/domains/auth/passkey-door.ts`, P2's definers | unit tests with the switch both ways; e2e 75 80 with the switch off |
| P4 | a partner owner's passkey saved by a master admin's Allow can't, for 72 hours, delete their other passkeys, invite, hand a store over or give a key (spec C3.6; security review P2 H1); the three L3 email words; a stricter code for the first master admin's set-up step, app_staff_bootstrap (owner, 2026-11-29: "yes") | P2's definers (remove, remove-all, invite, hand-over, give-key), `src/domains/email/staff-security.ts` | `npm run verify:tenancy` with a proof each, e2e 80 |

Each task ends with `impact-reviewer` on its diff; each phase with `security-reviewer` and `tenancy-auditor` on the
definers, `mockup-parity-reviewer` against the mockup, and the docs in spec § Phases amended in the same commit.

## Deviations
| Mockup element | What was built | Reason | Owner seen |
|---|---|---|---|
| Screen 2's list of saved passkeys (password manager, saved, used, Partner/Staff tag) | P0: the heading and both actions, no list | The list needs a definer that answers before a check: a migration, which waits for lane D's (P1 adds it) | yes, owner 2026-11-29 ("yes") |
| Screen 3's fingerprint tile in Frrata Admin; screens 1–3 in Admin | Admin keeps its key icon above screens 1–3 (its frame since 2026-11-12), no second tile on screen 3 | Admin's frame already draws an icon ("the same card in its own frame") | yes, owner 2026-11-29 ("yes") |
| Screens 6b–10 in Frrata Admin (the staff ask, waiting and save screens) | Admin's frame: its key icon and the signed-in email line above them, as on screens 1–3 | The frame is Admin's layout (since 2026-11-12), not the screen; the screens inside are as drawn | yes, owner 2026-11-29 ("yes") |
| No Sign out drawn under screens 4 and 6b–10 | the gate frame's "Sign out" under the card, on every gate screen (since P0, as on screens 1–3) | A locked screen needs a way out: a person on the wrong account would otherwise be stuck | yes, owner 2026-11-29 ("yes") |
| Screen 1's dark card ("Use a passkey for frata.vercel.app?", the email, the fingerprint, "Use a phone or tablet") | not drawn by the page | It is the browser's own passkey sheet, which appears on "Use passkey"; the mockup shows it for context, as the partner sign-in mockup did (built the same way, 2026-11-15) | yes, owner 2026-11-29 ("yes") |
| A toast "Passkey saved to …" after screen 3 | none | The reload replaces the gate and its toaster; the page that opens is the confirmation (none is drawn after screen 3) | not a deviation (not drawn) |
| Screen 6a's Device and Where | 'Saved to' (the password manager) and 'Saved' (the time) | A passkey stores no device or city; the browser session that saved it is on its audit row | yes, owner 2026-11-29 ("yes") |
| Screen 12's Device / Where / Asked list | one facts line ("Chrome on Mac · Bengaluru · Today, 10:42 am") | One RequestCard for Team, Frrata Admin › Partners and Staff (the mockup's own line: "One card in Team, Frrata Admin › Partners and Frrata Admin › Staff") | yes, owner 2026-11-29 ("yes") |
| Frrata Admin › Staff's card: device and city | the time only | Staff requests store no device or city | yes, owner 2026-11-29 ("yes") |
| Screen 9's chip "Allowed by Pia" | after the code is typed the passkey is saved at once; a Lead's self path shows "Waited 24 hours" | Typing the code and pressing Save passkey is one step, so there is no screen between | yes, owner 2026-11-29 ("yes") |
| The approver card's "Ends 9:07 am" | "Ends 9:07 am", then "Send it on WhatsApp or in person. Never by email." | Security review P2 M2: the code is worth only as much as the channel it travels by; the request email may sit in a stolen inbox | yes, owner 2026-11-29 ("yes") |

## Recorded
| Date | What | Owner of the fix |
|---|---|---|
| 2026-11-29 | e2e 40 fails when 100 runs before it: 100 leaves the shared test partner approved (on main too) | not lane G (orchestrator, 2026-11-29) |
| 2026-11-29 | Commit dfaf47a says "WIP … not yet passing", but its tenancy.sql is the final, passing proof (verify:tenancy through § 107 on a fresh Postgres) | — |
| 2026-11-29 | The 72-hour limit on a partner owner's recovered passkey (call 6) is not in P2: it changes the handover, invite and Give key definers. The orchestrator ruled it ships later as its own step (P4); security review P2 rated its absence HIGH (H1): until then, someone holding an owner's inbox AND a code from a master admin's Allow can delete the owner's other passkeys, invite and hand stores over at once | lane G, P4 (orchestrator, 2026-11-29); the window until P4 ships ACCEPTED by the owner, 2026-11-29 ("accept") |

| 2026-11-29 | Security review P2, fixed in 0189: "That wasn't me" and screen 6a only on a browser that raced (an 'add' challenge before the save; M1); Allow names the request the approver saw (L1); a browser with nothing allowed spends no code tries (L2); the release email skips removed people and carries the partner footer (L3) | done (proof § 111 cont.) |
| 2026-11-29 | Security review P2 L3, not fixed: the first-passkey email names the passkey only (no device, city, time); the disown email reads as an ordinary delete; the warning emails don't say when a Lead may save one alone | lane G, with P4 |
| 2026-11-29 | Security review P2 L4: `app_staff_bootstrap` takes a code the owner picks (e.g. 123456). Held by the asking browser and 10 tries an hour; the owner runs it once, in the SQL editor | owner's call |
| 2026-11-29 | Mockup parity P2 (fe3b629) failed on five rows, fixed: Team's card no longer repeats the person row; Admin › Partners' card is titled "Asked for a new passkey" with a Waiting chip; no tile above screen 9's Save a passkey; screen 8 has no Use my passkey link and no reason beside Save (a short code is a toast); the card has no "Can save one alone from" line (the email says it). The sixth (Admin's frame on 6b–10) is a Deviations row | done |
| 2026-11-29 | Team's person row read "waiting for your approval" beside the card's Allowed chip after Allow; it reads "allowed" now (screen 11a) | done |