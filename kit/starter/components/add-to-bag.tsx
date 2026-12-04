'use client'

import { useState, type ReactNode } from 'react'
import { bag, type Caps, type Photo } from '@/lib/bag'
import { add } from '@/lib/bag-ops'

type Size = { id: string; label: string; price: number; priorPrice: number | null; canBuy: boolean; note: string | null }

/** Sizes as buttons (Indian shoppers pick by tapping), the stock words for the picked size, then Add to bag (sticky on a
 *  phone). A sold-out size can't be picked; no size picked reads "Pick a size". The size guide button comes from the
 *  server (`guide`). Client code: this, the bag and the header count are all the script the product page runs. */
export function AddToBag({ title, handle, colour, image, caps, sizes, guide, model }: { title: string; handle: string; colour: string | null; image: Photo | null; caps: Caps; sizes: Size[]; guide: ReactNode; model: string | null }) {
  const one = sizes.length === 1 && sizes[0]!.canBuy
  const [pick, setPick] = useState<string | null>(one ? sizes[0]!.id : null)
  const [added, setAdded] = useState(false)
  const [full, setFull] = useState(false)
  const chosen = sizes.find((s) => s.id === pick)
  const soldOut = sizes.every((s) => !s.canBuy)
  return (
    <div className="buy">
      {sizes.length > 1 ? (
        <>
          <div className="lh"><span id="size-l" className="lbl">Size</span>{guide}</div>
          <div role="radiogroup" aria-labelledby="size-l" className="sizes">
            {sizes.map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={pick === s.id} disabled={!s.canBuy} aria-label={s.canBuy ? s.label : `${s.label}, sold out`} onClick={() => { setPick(s.id); setAdded(false); setFull(false) }}>{s.label}</button>
            ))}
          </div>
          {chosen?.note ? <p className="note">{chosen.note}</p> : null}
          {model ? <p className="mut model">{model}</p> : null}
        </>
      ) : null}
      <div className="addbar">
        <button type="button" className="btn add" disabled={soldOut || !chosen} onClick={() => { if (!chosen) return; const r = add({ variantId: chosen.id, handle, title, size: [chosen.label, colour].filter(Boolean).join(' · '), price: chosen.price, priorPrice: chosen.priorPrice, image }, caps); setFull(r === 'full'); setAdded(r === 'ok'); if (r === 'ok') bag.open(true) }}>
          {soldOut ? 'Sold out' : added ? 'Added to bag' : chosen ? 'Add to bag' : 'Pick a size'}
        </button>
      </div>
      {full ? <p role="alert" className="note">You can add up to {caps.maxLines} items. Remove one to add this.</p> : null}
      <p role="status" className="sr-only">{added ? 'Added to bag' : ''}</p>
    </div>
  )
}
