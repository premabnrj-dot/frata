'use client'

import { useEffect } from 'react'
import { useToast } from '@/components/ui/toast'

// =============================================================================
// FILE: src/components/passkeys/passkey-saved.tsx — "Passkey saved to Google Password Manager" on the page that opens after
// a first passkey (passkeys, simpler mockup screen 5). The gate and its toaster are gone after the reload, so the gate
// leaves the name in this tab's sessionStorage and the workspace's own toaster says it once.
// =============================================================================

export const SAVED_KEY = 'frrata-passkey-saved'

export function PasskeySaved() {
  const toast = useToast()
  useEffect(() => {
    let name: string | null = null
    try { name = sessionStorage.getItem(SAVED_KEY); sessionStorage.removeItem(SAVED_KEY) } catch { /* private mode: no toast */ }
    if (name !== null) toast.ok(name ? `Passkey saved to ${name}` : 'Passkey saved')
  }, [toast])
  return null
}

/** The gate's half: remember the name for the page that opens next. */
export function rememberSaved(name: string) {
  try { sessionStorage.setItem(SAVED_KEY, name) } catch { /* private mode: no toast */ }
}
