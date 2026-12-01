import Link from 'next/link'
import { button } from '@/components/ui/button'
import { pinIsRisky } from '@/domains/orders/pin-suggest'
import { Money } from '@/components/data/numeric'
import { Name } from '@/components/data/name'
import { PageHeader } from '@/components/layout/page-header'
import { Section } from '@/components/layout/section'
import { Badge } from '@/components/ui/badge'
import { Panel } from '@/components/ui/panel'
import { collect, paidLeft, savingsAsPaid } from '@/domains/orders/amounts'
import { currentMethod, orderState, paidAfterPacking, paidAfterSwitch, queueTab } from '@/domains/orders/order-state'
import { risk } from '@/domains/orders/risk'
import { CANCEL_LABEL, may, primaryAction, type CancelReason } from '@/domains/orders/work'
import { pick, urlFor } from '@/domains/media/sizes'
import { paise } from '@/domains/money/paise'
import { formatInr } from '@/lib/format'
import { ANY_MEMBER, requireMember } from '@/lib/auth/require-member'
import { ModuleSlot } from '@/components/modules/slots'
import { dateTimeIN, dayMonthIN, momentIN } from '@/lib/format-date'
import { orderDetail } from '@/lib/queries/order-detail'
import { EmailsCard } from '../_components/emails-card'
import { EMAIL_NAMES } from '@/domains/email/words'
import { AddNote, EditContact } from '../_components/contact-and-notes'
import { paymentKind } from '@/domains/orders/order-state'
import { eventLabel, PAYMENT, pdfHref, printHref, STATE } from '../_components/labels'
import { OrderActions } from '../_components/order-actions'
import { ShipPanel } from '../_components/ship-panel'
import { KeepCard, Timeline, TopLineCard, type TimelineRow } from '../_components/order-parts'
import { orderTopLine } from '@/domains/orders/top-line'
import { Icon } from '@/components/icons/icon'
import { saysOnline } from '@/domains/checkout/offer-text'
import { activityWords, cannotEdit, recordChanges, undoUntil, valuesChanged } from '@/domains/orders/edit'
import { EditItemsButton, ItemsArea } from '../_components/edit/items-area'
import { RefundRows, WaitingChange } from '../_components/edit/paid-online'
import { changeWords } from '@/domains/orders/edit'
import { canRetry, feeAbout, refundChains, refundedOf, refundLine } from '@/domains/orders/refunds'
import { orderToken } from '@/lib/crypto/secret-box'
import { scheme } from '@/lib/ekcode/cookie-name'
import { shopSettingsFor } from '@/lib/queries/storefront'

// =============================================================================
// FILE: src/app/(console)/console/orders/[number]/page.tsx
//
// ONE ORDER (1D·4c, docs/specs/2026-11-07-orders.md § 1D·2): the header with
// both badges and ONE primary action for its state (the rest under More), the
// risk card when it is Medium or High (reasons in words, one next step, Call
// and WhatsApp), the items as sold, the money, who it goes to (editable by
// owners and admins until packed), the team's notes and what people did. Found
// by number inside the member's own shop only. On a phone: one column, in the
// same order, the primary action fixed above the bottom bar.
// =============================================================================

export async function generateMetadata({ params }: { params: Promise<{ number: string }> }) {
  return { title: `Order ${(await params).number}` }
}

/** "Was M" (another size or colour) or "Was 2" (another quantity), for a line an items edit made. */
const wasOf = (was: { values: string[]; qty: number }, now: { optionValues: string[]; qty: number }) =>
  was.values.join('\u0000') !== now.optionValues.join('\u0000') ? valuesChanged(was.values, now.optionValues).from : `${was.qty}`

/** "Today, 10:14 am" inside a sentence: "today, 10:14 am". */
const midSentence = (w: string) => w.replace(/^(Today|Yesterday)/, (m) => m.toLowerCase())

/** "2nd", "3rd", "11th": a shopper's order count (Neel N2b, the shopper card). */
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`

const wa = (phone: string, text: string) => `https://wa.me/91${phone}?text=${encodeURIComponent(text)}`

export default async function OrderPage({ params }: { params: Promise<{ number: string }> }) {
  const auth = await requireMember(ANY_MEMBER)
  if (!auth.ok) return <Panel title={auth.message} />
  const tenantId = auth.membership.tenantId, role = auth.membership.role
  const raw = (await params).number
  const n = /^\d{1,9}$/.test(raw) ? Number(raw) : NaN
  const now = new Date()
  // One transaction: the order, everything around it, its risk and the shop's order letters (speed plan 1·7, F13).
  const d = await orderDetail(tenantId, n, now, role).catch((err) => { console.error('[order]', err instanceof Error ? err.name : err); return undefined })
  if (d === undefined) return <Panel title="We couldn’t load this order">Nothing was changed. Try again in a minute.</Panel>
  // Another shop's order is the same "not found" as one that does not exist.
  if (d === null) return <Panel title="No such order in your store">Check the number, or find it from <a href="/console/orders?tab=all" className="underline">all orders</a>.</Panel>

  const { o, lines, events, notes, facts, offers, shipment, source, emails, prefix } = d
  const label = `${prefix}-${o.number}`
  const state = orderState(o, now)
  const method = currentMethod(o)
  const r = state === 'unconfirmed' || state === 'held' ? (facts ? risk(facts) : { level: 'unknown' as const, reasons: [], next: 'We couldn’t read the risk checks. Look at the order before confirming.' }) : null
  const s = STATE[state]
  const pay = PAYMENT[paymentKind(o)] // the one rule the list, the filter and quick look read (N1c)
  const owed = collect(o)
  // What a cancel would send back: what reached Razorpay (amounts.ts — after a switch the COD fee is already off).
  // What the shopper's payments still hold: net of the refunds sent or queued for its edits (OE·2; impact review BLOCKER).
  const refund = paidLeft(o, d.ledger)
  const primary = primaryAction(state)
  // The Ship panel by queue tab; after an outcome it stays (nothing shown) so its toast's Undo survives the refresh.
  const tab = queueTab(state)
  const shipStage = tab === 'to_ship' ? 'to_ship' as const : tab === 'on_the_way' || tab === 'couldnt_deliver' ? 'on_the_way' as const
    : state === 'delivered' || state === 'rto' || state === 'rto_received' || state === 'lost' ? 'done' as const : null
  const can = { confirm: may('confirm', state, role), hold: may('hold', state, role), unhold: may('unhold', state, role), cancel: may('cancel', state, role), pack: may('pack', state, role), edit: may('edit', state, role), note: may('note', state, role) }
  // OE·2: a change waiting for the shopper's payment (nothing on the order changed yet; packing waits for it).
  const waiting = d.waiting ? { ...d.waiting, before: d.edits.get(d.waiting.eventId)?.before ?? [], after: d.edits.get(d.waiting.eventId)?.after ?? [] } : null
  // Items (OE·1): owners and admins, while cannotEdit says nothing, never on a support visit; Undo for 10 minutes.
  const itemsEditable = can.edit && cannotEdit(state, { waiting: !!waiting }) === null && !o.erasedAt && !auth.membership.supportSessionId
  const payLink = waiting ? await shopSettingsFor(tenantId).then((x) => (x ? `${scheme()}://${x.host}/orders#t=${orderToken(o.id)}` : '')).catch(() => '') : ''
  const inr = (x: number) => formatInr(paise(x))
  // A fee is said to the paisa (₹11.80, not ₹12): it is what Razorpay keeps.
  const inrFee = (x: number) => formatInr(paise(x), { decimals: true })
  const refundRows = refundChains(d.refunds).map((x) => ({ id: x.id, amount: x.amount, retry: canRetry(x), ...refundLine(x, dateTimeIN(x.notBefore), inrFee) }))
  // Already refunded or on its way for its edits (the cancel dialog says so), and about what Razorpay keeps if a change's
  // payment comes after "Ship without the change" (refunded in full: unit-economics review 2026-11-12).
  const refunded = refundedOf(d.ledger)
  const lateFee = waiting ? feeAbout(waiting.asked, d.ledger?.payments[0] ?? null) : 0
  const lastEdit = events.find((e) => e.kind === 'items_edited')
  const undoEvent = itemsEditable && lastEdit && !events.some((e) => e.undoes === lastEdit.id) && now <= undoUntil(lastEdit.at) ? lastEdit.id : null
  const why = (r?.reasons.join('; ') || r?.next || '').replace(/\.$/, '')
  const riskWarning = r && (r.level === 'high' || r.level === 'unknown') ? `${r.level === 'high' ? 'High risk' : 'Risk unavailable'}: ${why}. Confirm only once you have spoken to the customer.` : null
  // The top line (Neel N2b): what to do now, in money, from one rule (top-line.ts); the foot line it replaces is gone.
  const top = orderTopLine({ state, method, paid: !!o.paidAt, paidAfterPacking: paidAfterPacking(o), paidAfterSwitch: paidAfterSwitch(o), owed, refund, canCancel: can.cancel, inr,
    confirmedAt: o.confirmedAt ? midSentence(momentIN(o.confirmedAt, now)) : null, paidAt: o.paidAt ? midSentence(momentIN(o.paidAt, now)) : null,
    deliveredOn: o.deliveredAt ? dayMonthIN(o.deliveredAt) : null, riskFirst: r?.reasons[0] ?? null,
    cancelWhy: o.cancelReason ? `${CANCEL_LABEL[o.cancelReason as CancelReason] ?? o.cancelReason}${o.cancelNote ? `. ${o.cancelNote}` : ''}` : null })
  // The COD risk as a chip for every Pay on delivery order not yet on its way (the reasons stay in their card when high).
  const codRisk = facts && method === 'cod' && !o.paidAt && (state === 'unconfirmed' || state === 'held' || state === 'confirmed' || state === 'packed') ? risk(facts).level : null
  const history = [
    ...events.map((e) => {
      const edit = e.kind === 'items_edited' || e.kind === 'edit_requested' ? d.edits.get(e.id) : undefined
      // "emailed" only once it went; held for the Undo window (no message yet) or queued, it is waiting.
      const mail = edit ? emails.find((m) => m.kind === 'edited' && m.eventId === e.id) : undefined
      const email = !edit?.notify || events.some((x) => x.undoes === e.id) ? null : !mail || mail.state === 'queued' || mail.state === 'sending' ? 'waiting' as const : mail.state === 'sent' || mail.state === 'delivered' ? 'sent' as const : null
      const words = edit ? activityWords(recordChanges(edit.before, edit.after), { before: edit.totalBefore, after: edit.totalAfter }, email, inr) : ''
      // A change that asked the shopper to pay first says so (and what came of it is its own line below).
      const text = edit?.asked ? `Asked for ${inr(edit.asked)} · ${words.replace(/^Items changed · /, '')}` : edit ? words : eventLabel(e, (x) => CANCEL_LABEL[x as CancelReason] ?? x)
      return { at: e.at, text, who: e.actorKind === 'support' ? `${e.actorEmail ?? ''} · Frrata support` : e.actorEmail ?? 'Frrata' }
    }),
    { at: o.placedAt, text: source && source.channel !== 'direct' ? `Placed from ${source.label}` : method === 'cod' && !o.switchedToCodAt ? 'Placed · pay on delivery' : 'Placed · online', who: 'Shopper' },
    ...(o.paidAt ? [{ at: o.paidAt, text: 'Paid online', who: 'Razorpay' }] : []),
    ...(o.switchedToCodAt ? [{ at: o.switchedToCodAt, text: 'Switched to pay on delivery', who: 'Shopper' }] : []),
    ...[...d.edits.values()].flatMap((e) => (e.asked !== null && e.paidAt ? [{ at: e.paidAt, text: `Paid ${inr(e.asked)} for the change · items changed`, who: 'Shopper' }]
      : e.droppedReason === 'cannot_apply' && e.droppedAt ? [{ at: e.droppedAt, text: 'Paid for a change that could no longer apply · refunded', who: 'Razorpay' }] : [])),
  ].sort((a, b) => b.at.getTime() - a.at.getTime())
  // One timeline (owner, 2026-11-15): what people did, each note's text on its own row (its "Added a note" event gives who
  // wrote it, a support visit's included), and each email to the shopper in words.
  const noteEvents = events.filter((e) => e.kind === 'note_added')
  const timeline: TimelineRow[] = [
    ...history.filter((h) => h.text !== 'Added a note'),
    ...notes.map((x) => {
      const ev = noteEvents.find((e) => Math.abs(e.at.getTime() - x.at.getTime()) < 5_000)
      return { at: x.at, text: 'Note', body: x.body, who: ev?.actorKind === 'support' ? `${x.authorEmail} · Frrata support` : x.authorEmail ?? 'Your team' }
    }),
    ...(o.erasedAt ? [] : emails.map((e) => ({ at: e.at, text: `Email · ${(EMAIL_NAMES as Record<string, string>)[e.kind] ?? (e.kind === 'test' ? 'Test' : e.kind)} · ${e.words}`, who: 'Frrata' }))),
  ].sort((a, b) => b.at.getTime() - a.at.getTime()).map((x) => ({ ...x, when: dateTimeIN(x.at) }))

  return (
    <>
      <PageHeader title={label} back={{ href: '/console/orders', label: 'Orders' }}
        badges={<><Badge tone={s.tone}>{s.label}</Badge>{/* As drawn: the state, then how it is paid; a phone shows the state alone. */}
          {paymentKind(o) === 'cod' ? <Badge tone="warn" className="max-md:hidden">Pay on delivery</Badge> : <Badge tone={pay.tone} className="max-md:hidden">{pay.label}</Badge>}</>}
        meta={<><time dateTime={o.placedAt.toISOString()}>{momentIN(o.placedAt, now)}</time>{source && source.channel !== 'direct' ? <> · from {source.label}{source.campaign ? ` · ${source.campaign}` : ''}</> : null}{o.customerName && !o.erasedAt ? <> · <Name>{o.customerName}</Name></> : null}{o.invoiceNumber ? <> · Invoice <span className="font-num">{o.invoiceNumber}</span></> : null}{d.credits.length ? <> · Credit {d.credits.length === 1 ? 'note' : 'notes'} {d.credits.map((c, i) => <span key={c.number}>{i ? ', ' : ''}<span className="font-num">{c.number}</span></span>)}</> : null}</>}
        actions={<OrderActions orderId={o.id} number={label} primary={primary} waiting={waiting ? `Waiting for ${inr(waiting.asked)} from the shopper` : null}
          print={{ slip: may('print', state, role) ? printHref('slip', [o.number]) : null, invoice: o.invoiceNumber ? printHref('invoice', [o.number]) : null }}
          pdf={{ slip: may('print', state, role) ? pdfHref('slip', [o.number]) : null, invoice: o.invoiceNumber ? pdfHref('invoice', [o.number]) : null, credit: d.credits.length ? pdfHref('credit', [o.number]) : null }}
          credit={{ may: !d.credit && !!o.invoiceNumber && may('credit', state, role), number: d.credit?.number ?? null }}
          part={o.invoiceNumber && may('part_credit', state, role) ? { inclusive: o.pricesIncludeGst, lines: lines.map((l) => ({ id: l.id, title: [l.title, ...l.optionValues].join(' · '), qty: l.qty, stocked: !!l.stockTakenAt,
            left: l.qty - d.credits.reduce((a, c) => a + c.lines.filter((x) => x.lineId === l.id).reduce((b, x) => b + x.qty, 0), 0) })) } : null} riskWarning={riskWarning} heldPaid={state === 'held' && !!o.paidAt}
          may={{ hold: can.hold, unhold: can.unhold, cancel: can.cancel, pack: can.pack, confirm: can.confirm }}
          refund={refund} refundLabel={formatInr(paise(refund))} refunded={refunded ? formatInr(paise(refunded)) : null} stockTaken={lines.some((l) => l.stockTakenAt)} />} />

      <TopLineCard t={top} risk={codRisk} />
      {/* On a phone, the two ways to reach the shopper sit right under it (as drawn). */}
      {o.phone && !o.erasedAt ? (
        <div className="grid grid-cols-2 gap-2 md:hidden">
          <a href={`tel:+91${o.phone}`} className={button({ variant: 'secondary' })}>Call</a>
          <a href={wa(o.phone, `Hello, this is about your order ${label}.`)} target="_blank" rel="noopener" className={button({ variant: 'secondary' })}>WhatsApp</a>
        </div>
      ) : null}

      <div className="grid gap-6 pb-16 md:grid-cols-[minmax(0,1fr)_20rem] md:pb-0">
        <div className="min-w-0 space-y-6">
          {r && (r.level === 'high' || r.level === 'unknown') ? (
            <Section id="risk" title={r.level === 'high' ? 'High risk' : 'Risk unavailable'}>
              {/* The level as a mark and a word, the reasons as rows (visual changes, owner-approved 2026-11-08). */}
              <div className="flex items-start gap-3">
                <span aria-hidden="true" className={`grid size-10 shrink-0 place-items-center rounded-md ${r.level === 'high' ? 'bg-danger text-danger-text' : 'bg-muted text-muted-foreground'}`}><Icon name="risk" className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  {r.reasons.length ? <ul className="divide-y divide-border text-sm">{r.reasons.map((x) => <li key={x} className="py-1.5 first:pt-0">{x}</li>)}</ul> : null}
                  {r.next ? <p className="mt-2 text-sm font-medium">{r.next}</p> : null}
                </div>
              </div>
              {o.phone ? (
                <div className="flex flex-wrap gap-2">
                  <a href={`tel:+91${o.phone}`} className="inline-flex min-h-11 items-center rounded-md border border-input px-3 text-sm md:min-h-9">Call {o.phone}</a>
                  <a href={wa(o.phone, `Hello, this is about your order ${label}. Can you confirm it, please?`)} rel="noopener" target="_blank" className="inline-flex min-h-11 items-center rounded-md border border-input px-3 text-sm md:min-h-9">WhatsApp</a>
                </div>
              ) : null}
            </Section>
          ) : null}


          <ItemsArea orderId={o.id} number={label} undoEvent={undoEvent}>
          <Section id="items" flatOnPhone title="Items" action={itemsEditable || undoEvent ? <EditItemsButton canEdit={itemsEditable} /> : undefined}>
            {lines.length === 0 ? <p className="text-sm text-muted-foreground">No items on this order.</p> : null}
            <ul className="divide-y divide-border empty:hidden">
              {lines.map((l) => (
                <li key={l.id} className="flex items-center gap-3 py-3 text-sm first:pt-0">
                  {l.imageBase && l.imageWidths ? <img src={urlFor(l.imageBase, pick(l.imageWidths, 160))} alt="" width={48} height={60} data-photo className="h-[60px] w-12 rounded-sm object-cover" /> : <span aria-hidden className="h-[60px] w-12 rounded-sm bg-muted" />}
                  <span className="min-w-0 flex-1"><span className="font-medium">{l.title}</span>
                    <span className="block text-muted-foreground">{[...l.optionValues, l.sku].filter(Boolean).join(' · ')}</span>
                    {l.was ? <span className="block text-xs text-muted-foreground">Was {wasOf(l.was, l)}</span> : null}
                    {l.kind === 'preorder' ? <span className="block text-xs text-info-text">Pre-order{l.shipsBy ? ` · ships by ${dayMonthIN(new Date(`${l.shipsBy}T00:00:00+05:30`))}` : ''}</span> : null}
                    {l.kind === 'made_to_order' ? <span className="block text-xs text-muted-foreground">Made to order · {l.leadMinDays}–{l.leadMaxDays} days</span> : null}
                  </span>
                  <span className="text-right font-num">{l.qty} × <Money paise={paise(l.unitPrice)} /></span>
                </li>
              ))}
            </ul>
            <dl className="space-y-1 border-t border-border pt-3 text-sm">
              {savingsAsPaid(offers, currentMethod(o)).map((x, i) => (
                <div key={`${x.class}-${i}`} className="flex justify-between text-ok-text"><dt>{x.class === 'payment' ? (saysOnline(x.title) ? x.title : `${x.title} (paid online)`) : `Offer · ${x.title}`}</dt><dd>−<Money paise={paise(x.amount)} /></dd></div>
              ))}
              <div className="flex justify-between"><dt>Delivery{offers.some((x) => x.class === 'shipping') ? ' (offer)' : ''}</dt><dd>{o.shipping ? <Money paise={paise(o.shipping)} /> : 'Free'}</dd></div>
              {o.codCharge ? <div className="flex justify-between"><dt>Pay on delivery charge</dt><dd><Money paise={paise(o.codCharge)} /></dd></div> : null}
              {Number(o.gstTotal) !== 0 ? <div className="flex justify-between text-muted-foreground"><dt>GST {o.pricesIncludeGst ? '(included)' : ''}</dt><dd><Money paise={paise(o.gstTotal)} /></dd></div> : null}
              <div className="flex justify-between pt-1 font-medium"><dt>Total</dt><dd><Money paise={paise(o.total)} /></dd></div>
            </dl>
            {waiting ? <WaitingChange orderId={o.id} asked={waiting.asked} total={waiting.totalAfter} link={payLink} canAct={can.edit && !auth.membership.supportSessionId} lateFee={inrFee(lateFee)}
              changes={recordChanges(waiting.before, waiting.after).map((c) => `${c.title}: ${changeWords(c)}`)} /> : null}
            <RefundRows rows={refundRows} canAct={can.edit && !auth.membership.supportSessionId} />
          </Section>
          </ItemsArea>
          {shipStage ? <ShipPanel orderId={o.id} number={label} stage={shipStage} stockTaken={lines.some((l) => l.stockTakenAt)}
            may={{ ship: may('ship_self', state, role), outcome: may('deliver', state, role) }}
            shipment={shipment ? { courierName: shipment.courierName, trackingNumber: shipment.trackingNumber, byCourier: shipment.provider === 'shiprocket' } : null} couriers={d.couriers} /> : null}
          {d.keep ? <KeepCard k={d.keep} /> : null}
        </div>

        <div className="min-w-0 space-y-6">
          <ModuleSlot name="order.side" ctx={{ tenantId: auth.membership.tenantId, orderId: o.id }} at={now.toISOString()} />
          <Section id="customer" flatOnPhone title="Shopper" action={can.edit && !o.erasedAt ? <EditContact orderId={o.id} number={label} contact={{ customerName: o.customerName, phone: o.phone, addressLine: o.addressLine, area: o.area, landmark: o.landmark, pincode: o.pincode, city: o.city, state: o.state }} /> : undefined}>
            {o.erasedAt ? <p className="text-sm text-muted-foreground">Removed after 90 days. This online order was never paid.</p> : (
              <div className="space-y-1 text-sm">
                <p className="font-medium">{o.customerName ? <Name>{o.customerName}</Name> : '—'}</p>
                {/* Two lines, as drawn: the street, then city, PIN code and state. */}
                {[[o.addressLine, o.area, o.landmark].filter((x) => x && x.trim()).join(', '), [`${o.city} ${o.pincode}`, o.state].filter((x) => x && x.trim()).join(', ')].filter(Boolean).map((x) => <p key={x}>{x}</p>)}
                {o.phone ? <p className="flex flex-wrap items-center gap-x-3 pt-1 max-md:hidden"><span className="font-num">{o.phone}</span>
                  <a href={`tel:+91${o.phone}`} className="inline-flex min-h-6 items-center underline underline-offset-2">Call</a>
                  <a href={wa(o.phone, `Hello, this is about your order ${label}.`)} target="_blank" rel="noopener" className="inline-flex min-h-6 items-center underline underline-offset-2">WhatsApp</a></p> : null}
                {o.cancelReason ? <p className="pt-2 text-muted-foreground">Cancelled: {CANCEL_LABEL[o.cancelReason as CancelReason] ?? o.cancelReason}{o.cancelNote ? ` — ${o.cancelNote}` : ''}</p> : null}
              </div>
            )}
            {facts && !o.erasedAt ? (() => {
              // Customers CM·1: the line opens the customer (counts are as of this order; the customer page counts now).
              const words = facts.earlierOrders === 0 ? 'First order from this phone' : `${ordinal(facts.earlierOrders + 1)} order${facts.cameBack ? (facts.earlierOrders === 1 ? ' · the first came back' : ` · ${facts.cameBack === 1 ? 'one' : facts.cameBack} came back before this order`) : ''}${facts.fromOldStore?.earlier ? ` · ${facts.fromOldStore.earlier} from your old store` : ''}`
              return <p className="text-sm text-muted-foreground">{o.customerId ? <Link href={`/console/customers?id=${o.customerId}`} className="underline underline-offset-2">{words}</Link> : words}</p>
            })() : null}
            {/* feedback-ok: the PIN code's own record, red when many came back, not a failure after a button */}
            {d.pin && d.pin.outcomes ? <p className={`text-sm ${pinIsRisky(d.pin) ? 'text-danger-text' : 'text-muted-foreground'}`}>PIN code {o.pincode} · {d.pin.back} of {d.pin.outcomes} came back</p> : null}
          </Section>

          <Timeline rows={timeline} head={<>
            {can.note ? <AddNote orderId={o.id} /> : null}
            {o.erasedAt ? null : <EmailsCard orderId={o.id} email={o.email} canAct={can.edit && !auth.membership.supportSessionId} list={false}
              emails={emails.map((e) => ({ id: e.id, kind: e.kind, name: (EMAIL_NAMES as Record<string, string>)[e.kind] ?? (e.kind === 'test' ? 'Test' : e.kind), at: dateTimeIN(e.at), state: e.state, words: e.words }))} />}
          </>} />
        </div>
      </div>
    </>
  )
}
