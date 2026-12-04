'use client'

import { bag, useBag } from '@/lib/bag'
import { Icon } from './icons'
import { useLanding } from './landing'

/** The header's bag: opens the drawer, and is a plain link to /bag with no script. The number is the lines in this browser's bag. */
export function BagButton() {
  useLanding()
  const n = useBag().length
  return (
    <a href="/bag" className="ib" aria-label={n ? `Bag, ${n} ${n === 1 ? 'item' : 'items'}` : 'Bag'} onClick={(e) => { e.preventDefault(); bag.open() }}>
      <Icon name="bag" />{n ? <b className="cnt">{n}</b> : null}
    </a>
  )
}
