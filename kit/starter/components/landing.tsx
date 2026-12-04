import { useEffect } from 'react'

/** Keeps the shopper's own utm_ tags from their first page, so checkout credits where they came from. A hook the header's
 *  bag button (a client component on every page) runs, so it needs no client module of its own. */
export function useLanding() {
  useEffect(() => { try { if (!sessionStorage.getItem('landing') && /[?&]utm_/.test(location.search)) sessionStorage.setItem('landing', location.search) } catch { /* private window */ } }, [])
}
