'use client'

import { useSyncExternalStore } from 'react'

// The shopper's bag on this site, in this browser only. Checkout prices it again on the store's own checkout.
// Everything the bag shows is stored with the line (title, "Size · Colour", price as the page gave it, the smallest
// photo), so the bag reads no product from the store. `bag.v1` (older lines, no photo) is still read.
export type Photo = { url: string; width: number; height: number }
export type Line = { variantId: string; qty: number; handle: string; title: string; size: string; price: number; priorPrice: number | null; image: Photo | null }
/** The shop's own limits (`shop.cart`); the quote's own when the shop gives none. */
export type Caps = { maxLines: number; maxQty: number }
export const DEFAULT_CAPS: Caps = { maxLines: 20, maxQty: 10 }

const KEY = 'bag.v2'
const OLD = 'bag.v1'
const listeners = new Set<() => void>()
let snap: Line[] | null = null
const lineOf = (v: unknown): Line | null => {
  const l = v as Partial<Line> | null
  if (!l || typeof l.variantId !== 'string' || typeof l.title !== 'string' || typeof l.price !== 'number') return null
  return { variantId: l.variantId, qty: Math.max(1, Number(l.qty) || 1), handle: typeof l.handle === 'string' ? l.handle : '', title: l.title, size: typeof l.size === 'string' ? l.size : '', price: l.price, priorPrice: typeof l.priorPrice === 'number' ? l.priorPrice : null, image: l.image && typeof l.image.url === 'string' ? l.image : null }
}
const read = (): Line[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem(OLD) ?? '[]')
    return Array.isArray(v) ? v.map(lineOf).filter((l): l is Line => !!l) : []
  } catch { return [] }
}
const write = (lines: Line[]) => { snap = lines; try { localStorage.setItem(KEY, JSON.stringify(lines)) } catch { /* private window */ } listeners.forEach((l) => l()) }

// The drawer's state: open or not, and whether it opened because something was just added.
type Ui = { open: boolean; added: boolean }
let ui: Ui = { open: false, added: false }
const uiListeners = new Set<() => void>()
const setUi = (next: Ui) => { ui = next; uiListeners.forEach((l) => l()) }

export const bag = {
  get: (): Line[] => (snap ??= read()),
  /** 'full' when the bag already holds the most lines the shop allows and this is a new one. A line at the most it may hold stays there. */
  add(line: Omit<Line, 'qty'>, caps: Caps = DEFAULT_CAPS): 'ok' | 'full' {
    const all = bag.get(), at = all.find((l) => l.variantId === line.variantId)
    if (!at && all.length >= caps.maxLines) return 'full'
    write(at ? all.map((l) => (l === at ? { ...l, qty: Math.min(caps.maxQty, l.qty + 1) } : l)) : [...all, { ...line, qty: 1 }])
    return 'ok'
  },
  setQty(variantId: string, qty: number, caps: Caps = DEFAULT_CAPS) {
    if (qty < 1) return
    write(bag.get().map((l) => (l.variantId === variantId ? { ...l, qty: Math.min(caps.maxQty, qty) } : l)))
  },
  remove(variantId: string) { write(bag.get().filter((l) => l.variantId !== variantId)) },
  open(added = false) { setUi({ open: true, added }) },
  close() { setUi({ open: false, added: false }) },
}
const EMPTY: Line[] = []
const NO_UI: Ui = { open: false, added: false }
export const useBag = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, bag.get, () => EMPTY)
export const useDrawer = () => useSyncExternalStore((l) => { uiListeners.add(l); return () => uiListeners.delete(l) }, () => ui, () => NO_UI)
