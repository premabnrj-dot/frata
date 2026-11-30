'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Section } from '@/components/layout/section'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { useToast } from '@/components/ui/toast'
import { cameBackOrder, deliverOrder, lostOrder, shipOrder, undoOutcomeAction } from '../actions'
import { FIELD } from '@/components/ui/field'
import { settle } from '@/lib/settle'

// =============================================================================
// FILE: src/app/(console)/console/orders/_components/ship-panel.tsx
//
// THE ORDER PAGE'S SHIPPING (Ship S·0, design language 54–56): a packed order is shipped another way (courier and
// tracking number optional); a shipped one gets Delivered, Came back (with "Put the stock back") or Lost by the
// courier. Each is one tap (Came back and Lost ask first), with Undo in the toast. The server decides who may
// (`may`, passed in) and checks again in every action. No cost figure here: staff use it too. After an outcome the
// page still renders the panel (stage `done`, nothing shown) so the toast and its Undo survive the refresh (e2e 49).
// =============================================================================

type ShipPanelProps = {
  orderId: string; number: string
  stage: 'to_ship' | 'on_the_way' | 'done'
  may: { ship: boolean; outcome: boolean }
  shipment: { courierName: string | null; trackingNumber: string | null; byCourier: boolean } | null
  stockTaken: boolean
  /** The couriers this store shipped with (180 days), each with its orders that have an outcome and how many came back. */
  couriers?: { name: string; outcomes: number; back: number }[]
}

/** "4 of 96 of your orders came back" (counts, never a share that reads as this PIN's: unit-economics review N2b). */
const backWords = (c: { outcomes: number; back: number }) => (c.outcomes ? `${c.back} of ${c.outcomes} of your orders came back` : 'No deliveries yet')

function Panel({ orderId, number, stage, may, shipment, stockTaken, couriers = [] }: ShipPanelProps) {
  const router = useRouter()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [courier, setCourier] = useState(''), [tracking, setTracking] = useState('')
  const [ask, setAsk] = useState<null | 'came_back' | 'lost'>(null)
  const [restock, setRestock] = useState(true)
  const field = `${FIELD} w-full`

  async function go(word: string, fn: () => Promise<{ ok: true; eventId: string } | { ok: false; error: string }>) {
    if (busy) return
    setBusy(true)
    let r: { ok: true; eventId: string } | { ok: false; error: string }
    try { r = await fn() } catch { r = { ok: false, error: 'We couldn’t save that. Check your connection. Nothing was changed.' } }
    setBusy(false); setAsk(null)
    if (!r.ok) { toast.error(r.error); return }
    const eventId = r.eventId
    toast({ text: word === 'shipped' ? `${number} is on the way.` : `${number} marked ${word}.`, undo: async () => { const u = await undoOutcomeAction(eventId); settle(router); return u.ok ? { ok: true } : { ok: false, error: u.error } } })
    settle(router)
  }

  if (stage === 'done') return null
  if (stage === 'to_ship') {
    if (!may.ship) return null
    return (
      // As drawn (Neel N2b): the couriers this store uses as cards, each with its own came-back count; picking one fills
      // the courier. Booking through a courier waits for a Shiprocket connection (Deviations).
      <Section id="ship" flatOnPhone title="Shipping">
        {couriers.length ? (
          <fieldset className="grid gap-2 sm:grid-cols-3">
            <legend className="sr-only">Courier</legend>
            {[...couriers.map((c) => ({ key: c.name, title: c.name, sub: backWords(c) })), { key: '', title: 'Ship another way', sub: 'Your own courier and tracking number' }].map((c) => {
              const on = courier.trim().toLowerCase() === c.key.toLowerCase() && (c.key !== '' || !couriers.some((x) => x.name.toLowerCase() === courier.trim().toLowerCase()))
              return (
                <label key={c.key || 'other'} className={`flex cursor-pointer flex-col gap-0.5 rounded-mid border p-3 text-sm ${on ? 'border-ring bg-select' : 'border-border hover:bg-accent'}`}>
                  <span className="flex items-center gap-2"><input type="radio" name="ship-courier-pick" checked={on} onChange={() => setCourier(c.key)} /><b className="font-medium">{c.title}</b></span>
                  <span className="text-small text-muted-foreground">{c.sub}</span>
                </label>
              )
            })}
          </fieldset>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><label htmlFor="ship-courier" className="block text-sm font-medium">Courier</label>
            <input id="ship-courier" value={courier} maxLength={60} onChange={(e) => setCourier(e.target.value)} placeholder="Professional Couriers" className={field} /></div>
          <div className="space-y-1"><label htmlFor="ship-tracking" className="block text-sm font-medium">Tracking number</label>
            <input id="ship-tracking" value={tracking} maxLength={40} onChange={(e) => setTracking(e.target.value)} className={`${field} font-mono`} /></div>
        </div>
        <div><Button onClick={() => void go('shipped', () => shipOrder(orderId, { courierName: courier || undefined, trackingNumber: tracking || undefined }))} aria-disabled={busy}>Mark shipped</Button></div>
      </Section>
    )
  }
  return (
    <Section id="ship" flatOnPhone title="On the way">
      {shipment ? <p className="text-sm">{shipment.courierName ?? 'Courier not named'}{shipment.trackingNumber ? <> · <span className="font-mono">{shipment.trackingNumber}</span></> : null}</p> : null}
      {shipment?.byCourier ? <p className="text-sm text-muted-foreground">Shipped with Shiprocket. Its tracking sets delivered or came back.</p>
        : may.outcome ? (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void go('delivered', () => deliverOrder(orderId))} aria-disabled={busy}>Mark delivered</Button>
            <Button variant="secondary" onClick={() => { setRestock(stockTaken); setAsk('came_back') }} aria-disabled={busy}>Came back</Button>
            <Button variant="ghost" onClick={() => setAsk('lost')} aria-disabled={busy}>Lost by the courier</Button>
          </div>
        ) : <p className="text-sm text-muted-foreground">The owner or a manager marks it delivered or came back.</p>}
      <Dialog open={ask === 'came_back'} onClose={() => setAsk(null)} title={`${number} came back?`}
        description="It came back to the store without being delivered. Nothing was collected."
        actions={<><Button variant="secondary" data-autofocus onClick={() => setAsk(null)}>Not yet</Button><Button onClick={() => void go('came back', () => cameBackOrder(orderId, restock))} aria-disabled={busy}>Came back</Button></>}>
        {stockTaken ? <label className="flex min-h-6 items-center gap-2 text-sm"><input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} />Put the stock back (it can’t be undone after)</label> : null}
      </Dialog>
      <Dialog open={ask === 'lost'} onClose={() => setAsk(null)} title={`Lost by the courier?`}
        description="The courier lost or damaged the parcel. It is never billed as delivered. Claim it with the courier."
        actions={<><Button variant="secondary" data-autofocus onClick={() => setAsk(null)}>Not yet</Button><Button variant="destructive" onClick={() => void go('lost', () => lostOrder(orderId))} aria-disabled={busy}>Mark lost</Button></>} />
    </Section>
  )
}

export function ShipPanel(p: ShipPanelProps) {
  return <Panel {...p} />
}
