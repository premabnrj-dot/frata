'use client'

import dynamic from 'next/dynamic'
import { Button } from '@/components/ui/button'
import { PACK } from '@/domains/studio/prices'

// =============================================================================
// FILE: studio/_live/refusal.tsx — the button beside a credit refusal (V3b first page § 3, approved 2026-11-24): "Buy 100
// credits" for a short balance, "Raise by 50" for a client's used-up budget. Each is the Credits and billing page's own
// button and dialog (credits/credits-parts.tsx), loaded when a refusal first shows one (the page's script pin, 133.4 kB).
// A person who may not buy or raise sees the words only (refusedWords' `ask`).
// =============================================================================

const wait = (label: string) => () => <Button size="sm" variant="secondary" disabled>{label}</Button>
const Buy = dynamic(() => import('../../(workspace)/credits/credits-parts').then((m) => m.BuyCredits), { ssr: false, loading: wait(`Buy ${PACK.credits} credits`) })
const Raise = dynamic(() => import('../../(workspace)/credits/credits-parts').then((m) => m.RaiseBudget), { ssr: false, loading: wait('Raise by 50') })

export function RefusalAction({ why, linkId, onDone }: { why: string; linkId: string | null; onDone: () => void }) {
  if (why === 'balance') return <Buy label={`Buy ${PACK.credits} credits`} variant="secondary" onDone={onDone} />
  if (why === 'client_budget' && linkId) return <Raise linkId={linkId} variant="secondary" onDone={onDone} />
  return null
}
