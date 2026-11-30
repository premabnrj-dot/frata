'use client'

import { useTransition } from 'react'
import { RemoveButton } from '@/components/ui/remove-button'
import { useRouter } from 'next/navigation'
import { Section } from '@/components/layout/section'
import { button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { setShopLogo } from '../actions'
import { drawnNow, settle } from '@/lib/settle'

/** The shop's logo (Settings › Store details; search and sharing S1·6): the shop's header, its tab icon and its markup. */
export function ShopLogo({ tenantId, current }: { tenantId: string; current: string | null }) {
  const router = useRouter()
  const [busy, start] = useTransition()
  const toast = useToast()
  const choose = (file: File | undefined) => {
    if (!file) return
    start(async () => {
      try {
        const { uploadPhoto } = await import('../../products/_components/upload-photos')
        const up = await uploadPhoto(file, tenantId, () => {}, 'brand')
        const since = drawnNow() // after the upload: this write follows no press
        const r = await setShopLogo(tenantId, up.base)
        if (!r.ok) { toast.error(r.error); return }
        toast.ok(r.waits ? 'Sent to the owner.' : 'Saved.'); settle(router, since)
      } catch (e) { toast.error(e instanceof Error ? e.message : 'That upload was refused.') }
    })
  }
  const remove = () => start(async () => {
    const r = await setShopLogo(tenantId, null)
    if (!r.ok) toast.error(r.error); else { toast.ok(r.waits ? 'Sent to the owner.' : 'Removed.'); settle(router) }
  })
  return (
    <Section>
      <h2 className="text-section font-semibold">Logo</h2>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-16 w-40 items-center justify-center rounded-md border border-border bg-muted p-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- our own Blob file, as the shop shows it */}
          {current ? <img src={current} alt="Store logo" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted-foreground">Your store’s name</span>}
        </div>
        <label className={button({ variant: 'secondary' })}>
          {busy ? 'Saving…' : current ? 'Replace' : 'Upload logo'}
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {current && <RemoveButton label="Remove logo" disabled={busy} onClick={remove} />}
      </div>
    </Section>
  )
}
