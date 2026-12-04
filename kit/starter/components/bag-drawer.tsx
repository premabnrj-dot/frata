'use client'

import { useEffect, useRef } from 'react'
import { bag, useBag, useDrawer } from '@/lib/bag'
import { BagView, type BagWords } from './bag-view'
import { Icon } from './icons'

/** The bag as a modal sheet (<dialog>: focus is held inside, Escape closes it, focus goes back to where it was). Loaded
 *  only when the shopper first adds something or taps the bag (components/bag-drawer-loader.tsx). */
export default function BagDrawer({ words }: { words: BagWords }) {
  const ref = useRef<HTMLDialogElement>(null)
  const ui = useDrawer()
  const n = useBag().length
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (ui.open && !d.open) d.showModal()
    if (!ui.open && d.open) d.close()
  }, [ui.open])
  return (
    <dialog ref={ref} className="bagd" aria-labelledby="bag-t" onClose={() => bag.close()} onClick={(e) => { if (e.target === ref.current) bag.close() }}>
      <div className="dr-h">
        <h2 id="bag-t" className="ti">Your bag{n ? ` (${n})` : ''}</h2>
        <button type="button" className="ib" onClick={() => bag.close()} aria-label="Close"><Icon name="close" /></button>
      </div>
      {ui.added ? <p className="added" role="status"><Icon name="check" size={16} />Added to bag</p> : null}
      <div className="bagb"><BagView words={words} onContinue={() => bag.close()} /></div>
    </dialog>
  )
}
