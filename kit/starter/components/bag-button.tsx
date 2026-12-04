'use client'

import { useBag } from '@/lib/bag'
import { Icon } from './icons'

/** The header's bag: a link to /bag with the number of lines in it (this browser's bag). Client code, with Add to bag. */
export function BagButton() {
  const n = useBag().length
  return (
    <a href="/bag" className="ib" aria-label={n ? `Bag, ${n} ${n === 1 ? 'item' : 'items'}` : 'Bag'}>
      <Icon name="bag" />{n ? <b className="cnt">{n}</b> : null}
    </a>
  )
}
