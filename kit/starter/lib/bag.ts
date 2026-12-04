'use client'

import { useSyncExternalStore } from 'react'

// The shopper's bag on this site, in this browser only. Checkout prices it again on the store's own checkout.
// Everything the bag shows is stored with the line (title, "Size · Colour", price as the page gave it, the smallest
// photo), so the bag reads no product from the store. `bag.v1` (older lines, no photo) is still read.
export type Photo = { url: string; width: number; height: number }
export type Line = { variantId: string; qty: number; handle: string; title: string; size: string; price: number; priorPrice: number | null; image: Photo | null }
/** The shop's own limits (`shop.cart`); the quote's own when the shop gives none. */
export type Caps = { maxLines: number; maxQty: number }

const KEY = 'bag.v2'
const OLD = 'bag.v1'
const listeners = new Set<() => void>()
let snap: Line[] | null = null
// A stored line is the shopper's own browser's: the fields a view needs are given their defaults, a line without an id, title or price is dropped.
const lineOf = (l: Partial<Line> | null): Line | null =>
  l && l.variantId && l.title && l.price ? { qty: 1, handle: '', size: '', priorPrice: null, image: null, ...l, variantId: l.variantId, title: l.title, price: l.price } : null
const read = (): Line[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem(OLD) ?? '[]')
    return Array.isArray(v) ? v.map(lineOf).filter((l): l is Line => !!l) : []
  } catch { return [] }
}
export const write = (lines: Line[]) => { snap = lines; try { localStorage.setItem(KEY, JSON.stringify(lines)) } catch { /* private window */ } listeners.forEach((l) => l()) }

// The drawer: 0 closed, 1 open, 2 open because something was just added.
let ui = 0
const uiListeners = new Set<() => void>()
const setUi = (n: number) => { ui = n; uiListeners.forEach((l) => l()) }

export const bag = {
  get: (): Line[] => (snap ??= read()),
  open(added = false) { setUi(added ? 2 : 1) },
  close() { setUi(0) },
}
const EMPTY: Line[] = []
export const useBag = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, bag.get, () => EMPTY)
export const useDrawer = () => useSyncExternalStore((l) => { uiListeners.add(l); return () => uiListeners.delete(l) }, () => ui, () => 0)
