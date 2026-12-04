'use client'

import { useState, type ReactNode } from 'react'
import { bag } from '@/lib/bag'

type Size = { id: string; label: string; price: number; canBuy: boolean; note: string | null }

/** Sizes as buttons (Indian shoppers pick by tapping), the stock words for the picked size, then Add to bag (sticky on a
 *  phone). A sold-out size can't be picked; no size picked reads "Pick a size". The size guide button comes from the
 *  server (`guide`). Client code: this, the bag and the header count are all the script the product page runs. */
export function AddToBag({ title, colour, sizes, guide, model }: { title: string; colour: string | null; sizes: Size[]; guide: ReactNode; model: string | null }) {
  const one = sizes.length === 1 && sizes[0]!.canBuy
  const [pick, setPick] = useState<string | null>(one ? sizes[0]!.id : null)
  const [added, setAdded] = useState(false)
  const chosen = sizes.find((s) => s.id === pick)
  const soldOut = sizes.every((s) => !s.canBuy)
  return (
    <div className="buy">
      {sizes.length > 1 ? (
        <>
          <div className="lh"><span id="size-l" className="lbl">Size</span>{guide}</div>
          <div role="radiogroup" aria-labelledby="size-l" className="sizes">
            {sizes.map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={pick === s.id} disabled={!s.canBuy} aria-label={s.canBuy ? s.label : `${s.label}, sold out`} onClick={() => { setPick(s.id); setAdded(false) }}>{s.label}</button>
            ))}
          </div>
          {chosen?.note ? <p className="note">{chosen.note}</p> : null}
          {model ? <p className="mut model">{model}</p> : null}
        </>
      ) : null}
      <div className="addbar">
        <button type="button" className="btn add" disabled={soldOut || !chosen} onClick={() => { if (chosen) { bag.add({ variantId: chosen.id, title, size: [chosen.label, colour].filter(Boolean).join(' · '), price: chosen.price }); setAdded(true) } }}>
          {soldOut ? 'Sold out' : added ? 'Added to bag' : chosen ? 'Add to bag' : 'Pick a size'}
        </button>
      </div>
      <p role="status" className="sr-only">{added ? 'Added to bag' : ''}</p>
    </div>
  )
}
