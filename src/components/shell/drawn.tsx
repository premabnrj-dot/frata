'use client'

import { useEffect } from 'react'
import { noteDrawn } from '@/lib/settle'

/** Counts each server draw of the shell this tab commits: `id` is new on every server render (an action's reply that
 *  redrew, a refresh), so settle() knows a write's own reply landed and need not refresh (src/lib/settle.ts). */
export function Drawn({ id }: { id: string }) {
  useEffect(() => { noteDrawn() }, [id])
  return null
}
