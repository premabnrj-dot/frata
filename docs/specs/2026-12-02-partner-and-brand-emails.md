# Partner and brand emails — closing the email map
Status: active (D·1 only; D·2/D·3 stay draft) · Date: 2026-12-02 · Mockup: https://claude.ai/artifact/3SDoJCcop5w69oYim4pPZx
(`docs/mockups/2026-12-02-partner-notices.html`) · Approved: owner, 2026-12-02 (D·1: all six events, email + in-app,
none required; colour by kind; detail drawer; the needs-you popup as a new third popup kind)
Builds on: `docs/specs/2026-11-08-messaging.md` (E·0–E·2, built), `docs/plans/2026-11-11-email.md` (held: partner
notices, E·3 own domain), `docs/specs/2026-11-11-email-marketing.md` (parked by the owner, 2026-11-11)

## Goal
Problem 1 (COD/RTO) already gets order emails; problem 6 (true profit) and partner retention are unserved. A partner
who finds out a client ended the engagement from a dead login, or a merchant who never hears a partner's draft is
ready, both cost Frrata a relationship it didn't have to lose. Measure: partner notices delivered ÷ events that
should raise one = 100% (none today); share of shop order mail sent from the shop's own domain once E·3 ships;
no new support ticket of the form "how do I know what my partner/client did."

## Job
Every pair in the product tells the other what it needs to know, in writing it recognises as its own, without a
developer and without reading English-teacher prose.

## What exists today (code map, 2026-12-02)
One engine, two layouts, already built and shipped (E·0–E·2, 2026-11-11):

| Pair | Exists? | How | Where |
|---|---|---|---|
| Frrata → merchant | **Yes** | `frrataEmail` layout; billing, support-visit-opened, handover accepted/owner changed, Admin compose (fan-out) | `src/domains/email/notices.ts`, `src/lib/email/notice-sender.ts` |
| Merchant → shopper | **Yes** | `shopEmail` layout, shop's own logo/accent (`emailBrand`), per-kind wording overrides (`shop_emails`), Settings editor + preview + test send | `src/domains/email/{words,layouts}.ts`, `src/app/(console)/console/settings/emails` |
| Frrata → partner | **Partial** | `frrataEmail` layout, but only Studio-credit billing (low balance, 80% budget, pre-debit, renewal failed, paid, details changed) | `src/domains/email/partner-credits.ts` |
| Frrata → staff | **Yes** | `frrataEmail` layout, security-relevant staff mail | `src/domains/email/staff-security.ts` |
| Sign-in (all roles) | **Yes, but generic** | Supabase's magic-link mail through the Send Email Hook — same template for a merchant member, a partner invite, a handover accept. Reused, not written for the moment | `src/app/api/auth/send-email/route.ts`, `handover-actions.ts`, `partner/team/actions.ts` |
| **Partner ↔ merchant, every non-billing event** | **No** | Nothing raises a notice for: a partner invited to build a store, a handover offered/accepted, a client ends the engagement, a change request approved/declined, a store/page published, an assignment added/removed, a Builder draft ready for review | — (held, E·1 task list, "partner notices held") |
| Shopper marketing (campaigns, flows) | **No** | Designed, mockup approved for review, **parked by the owner 2026-11-11** | `docs/specs/2026-11-11-email-marketing.md` |
| Own domain for shop mail | **No** | Every shop's order mail still sends from the shared `frratamail.app`; a shop's logo and accent are on the mail, but the **From domain is Frrata's, not the shop's** | held as E·3 |

So three of the six pairs the request named are unserved: **merchant → partner**, **partner → merchant**, and the
non-billing half of **Frrata → partner**. The fourth gap — shopper marketing — is a deliberate park, not an oversight;
it is not reopened here except where E·3 is a shared prerequisite.

## Research — what to take
- **Shopify Partners / agency platforms** (Shopify Partner Dashboard, Webflow, WordPress agency plugins): the
  platform, not the agency, sends the client-facing mail, worded platform-neutral ("A collaborator was added to your
  store") — the agency never gets its own From address or logo inside it. *Taken:* Frrata stays the one sender for
  partner↔merchant mail too; a partner gets no visual identity in it, only its name as a fact ("Studio Ten added a
  change"). This avoids a second branding system and a second trust question (whose name is this mail really from).
- **Stripe Connect, Linear workspaces** (in-app inbox + typed email, critical types locked on): confirms the existing
  `notices` + `notice_prefs` table already built for merchants is the right shape for partners too — same engine,
  new audience, not a new system.
- **Baymard / Courier.com (dark mode, logos on a plate)**: already followed by the two existing layouts; nothing new
  needed here.
- *No current source found* on Indian-market partner/agency email conventions — "Indianism" in content means tone
  (see below), not a new design pattern; treated as unverified where it would otherwise be cited as a convention.

### On "Indianism" and simple wording
The shop layout and `words.ts` already read as direct, warm, short sentences ("We've got your order and we're
getting it ready," "Finish paying to keep your order, or choose pay on delivery") — COD-aware, rupee-first, no
corporate filler. That register should carry into partner and notice mail (e.g. "Studio Ten's access to Vibe
Clothing ended" rather than "Your collaborator access has been revoked"). Two decisions for the owner:
1. **No regional-language mail yet.** English stays the only language (as `words.ts` already states, spec § 8);
   nothing in this proposal changes that. A Hindi/regional pass is a separate, later decision with its own cost
   (translation, RTL-safe layout checks) and no signal yet that it is needed.
2. **Festive-calendar subject lines belong to the parked marketing spec**, not here — pulling them into transactional
   mail (e.g. a "Shipped" email wished Diwali) mixes an operational message with a promotional one and risks the
   Gmail/Microsoft bulk-sender rules already in `frata-integrations` § Email. Recommendation: leave festive tone to
   M·4 when marketing is unparked.

## Design — the three mails this proposal adds, and the one deliverability fix

**D·1 Partner notices (revives E·1's held item).** Reuses `notices` / `notice_prefs` / `app_admin_notice_fanout`
exactly as merchants already have them, with a partner member as the recipient instead of a shop member:
- Merchant → partner (through Frrata, Frrata layout, partner's name as a fact, no partner branding — see Research):
  a client approved/declined a change request, paused or ended the engagement, a budget was raised.
- Partner → merchant (same path, reversed): a Lead/Builder was assigned, a draft/page is ready for review, a
  handover was offered, a store was published.
- Partner workspace gets the same bell + unread pill + `/partner/notices` page the console already has, not a new
  component.

**D·2 Frrata → partner, the rest of the lifecycle.** Same `frrataEmail` layout and `partner-credits.ts` pattern,
new facts: application approved/declined, a member invited/accepted/removed, a passkey request needing the owner's
decision (today only in-app — a partner who isn't looking at the screen misses it).

**D·3 Own domain for shop mail (E·3, the deliverability prerequisite).** Without this, "customized as per the
merchant" is half true: the shop's logo and colour are there, but every inbox shows the mail came from
`frratamail.app`. Two consequences worth the owner's attention: (a) a shop that later wants marketing mail cannot
have it (the marketing spec already makes this a hard requirement, since Gmail judges bulk sending by the From
domain); (b) order mail itself reads more trustworthy, and resists spoofing better, from the shop's own domain.
This is **shared infrastructure**, not a new template — the layouts are unchanged; only the sending domain and its
SES identity per shop move.

**Not proposed:** a partner-branded visual layer (logo/colour) on any mail, a block/visual editor beyond the
existing plain-text field overrides, or any change to the parked marketing spec.

## Design review (frata-planning § 3 — summary; full agent run before a plan is written)
- **Tenancy/security** — identical shape to the merchant notices already proven (proof 65/66): a definer computes the
  audience (a partner member, not a shop), the row and its outbox entry are written by the definer in one
  transaction, `frata_app` never inserts a notice. No new surface: `tenancy-auditor` and `security-reviewer` run on
  the plan before code, same as E·1.
- **Modularity/SSOT** — zero new engines. `src/domains/messaging/events.ts` gains partner event kinds; `notices.ts`
  gains partner wording; the sender, the outbox kind, the bell component are reused untouched.
- **YAGNI** — partner visual branding, regional language, and festive tone are all named above and deliberately
  left out, each with the signal that would reopen it (a partner asks to be named on a page they didn't send; the
  owner reopens the marketing spec; a support pattern shows a language gap).
- **Scalability** — D·1/D·2 add outbox rows and `email_messages` rows at the same per-event rate partner actions
  already happen at (far below order volume); no new hot path. D·3 adds one SES tenant setup call per shop domain,
  already designed in decision 12 of the E·0–E·2 plan (paced, 1/s) — this proposal does not change that design, only
  un-holds it.
- **Maintainability/customizability** — one template engine stays one template engine: adding a third audience to
  `frrataEmail` is a data problem (which facts, which words), not a new layout. Customizability for merchants is
  already at the right depth (`shop_emails` plain-text overrides, Revert, preview on a real order); this proposal
  does **not** add per-partner wording overrides — partner mail is Frrata's own operational voice, not something a
  partner edits, matching Research's "no second branding system" call.

## Out of scope (with the signal that brings each back)
- Shopper email marketing — stays parked; reopened only by the owner.
- Any partner-visible branding on mail — reopened if a partner explicitly asks and the owner agrees it is worth a
  second trust surface.
- Regional-language mail — reopened by a measured support signal, not by this proposal.
- WhatsApp for any of these pairs — M·1 territory, not written here.

## Phases (mockup before code, per Rule 1)
1. **D·1 Partner notices** — events, definer, workspace bell/page, 4–6 notice kinds.
2. **D·2 Frrata → partner lifecycle mail** — application, membership, passkey-request kinds on the existing layout.
3. **D·3 Own domain (E·3)** — SES identity + DNS per shop, cutover of existing order mail; unblocks marketing later
   if the owner reopens it.

## Owner calls (recommendation first)
1. **Partner mail carries no partner branding** — one sender, one trust signal, per Research. 2. **No regional
   language yet** — English only, revisit on a real signal. 3. **Order of phases: D·1 before D·3** — partner notices
   are pure gap-filling with existing infrastructure and ship fastest; D·3 touches every shop's DNS and deserves its
   own careful rollout, not bundled under this request. 4. **Decided (2026-12-02): all six partner events get a
   notice, email and in-app, none required-locked** — client approved/declined a change, client ended the
   engagement, a person assigned, a budget raised, a handover offered, a draft ready for review.

## Notices page — recorded additions (mockup `docs/mockups/2026-12-02-partner-notices.html`, 2026-12-02)
Beyond D·1's content, the owner asked for three UI changes that apply to both the console's and the partner
workspace's Notices page (one component, Research § "no second branding system" still holds):
1. **Colour by kind**, reusing the five existing status tokens — no new hex: `billing` → warn, `security` → danger,
   `frrata_action` → info, `product_update`/the new informational partner events → neutral, `needs_you` (and the
   two action-needed partner events, handover offered and draft ready for review) → the one action colour, not a
   status tone, since it is literally a call to action. The unread/read dot carries the colour (filled when unread,
   a coloured ring when read), so one mark does both jobs instead of a second colour code.
2. **A detail drawer**, not a bigger inline row: opening a notice slides in a panel (desktop: from the right, over
   a scrim; phone: the existing Dialog sheet) with the full title, body, source facts and its action if it has one.
   The list stays mounted behind it — closing returns to where it was, nothing re-fetched.
3. **A popup for the notices that block a decision** — proposed as a new, third popup kind beside Dialog's confirm
   and setup popups (frata-design-language § Feedback rule 4), so it needs the owner's sign-off before it is
   written into that skill. Only `needs_you`-class notices (a brand/checkout change waiting, a handover offered, a
   draft ready for review) interrupt with it; the other four of the six partner events and all FYI types stay
   list-only. Full design in the mockup § "Needs you" popup and § Your calls.
