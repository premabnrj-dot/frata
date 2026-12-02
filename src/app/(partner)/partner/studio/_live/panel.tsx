'use client'

import { useEffect, useRef } from 'react'
import { Icon } from '@/components/icons/icon'
import { ICON_BUTTON } from '@/components/ui/panel-rail'
import { ResizeEdge } from '@/components/ui/resize-edge'
import { TabPanel, Tabs } from '@/components/ui/tabs'
import { PanelError } from '@/components/studio/panel-error'
import { PANELS } from '@/domains/studio/layout'
import { PANEL_TABS, type PanelTab } from '@/domains/studio/screen'
import { cn } from '@/lib/utils'

// The panel (Studio screen mockup 2026-12-02 `.hi` and `.insp`): Design, Checks and Versions under one switch (Code is
// hidden until a code view exists: owner call 3), the Checks tab with its count. On a computer it is the right column,
// its own 48 px head in the top row and its edge resizing it; from 768 to 1023 it opens over the preview. On a phone it
// is a sheet from the bottom (owner call 8), its tabs and Close in a 56 px head: a native modal dialog (data-dialog, the
// console's sheet motion and scrim), so the screen behind is inert, Esc, Back and a tap on the scrim close it, and focus
// goes back to the panel button. Loaded when first opened (the page's script pin): the panel starts closed at every visit.

const WORDS: Record<PanelTab, string> = { design: 'Design', checks: 'Checks', versions: 'Versions' }
const NAME = 'Design, checks and versions'

export function Panel({ id, base, phone, over, width, onWidth, tab, onTab, onClose, toFix, children }: {
  id: string; base: string; phone: boolean; over: boolean; width: number; onWidth: (w: number) => void
  tab: PanelTab; onTab: (t: PanelTab) => void; onClose: () => void; toFix: number
  children: Record<PanelTab, React.ReactNode>
}) {
  const sheet = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = sheet.current; if (d && !d.open) d.showModal() }, [])
  const tabs = (
    <Tabs base={base} label={NAME} variant="switch" value={tab} onChange={onTab}
      tabs={PANEL_TABS.map((t) => ({ id: t, label: t === 'checks' && toFix
        ? <>Checks <span className="inline-grid h-4.5 min-w-4.5 place-items-center rounded-full bg-warn px-1.5 text-kbd leading-none font-semibold text-warn-text">{toFix}<span className="sr-only"> to fix</span></span></>
        : WORDS[t] }))} />
  )
  const body = (
    <div className="min-h-0 overflow-auto px-3.5 py-3 outline-none focus-visible:ring-3 focus-visible:ring-halo" tabIndex={0} aria-label="Panel">
      {PANEL_TABS.map((t) => <TabPanel key={t} base={base} id={t} value={tab}>{t === 'design' ? children[t] : t === tab ? <PanelError>{children[t]}</PanelError> : null}</TabPanel>)}
    </div>
  )
  if (phone) return (
    <dialog ref={sheet} id={id} data-dialog="" aria-label={NAME} onCancel={(e) => { e.preventDefault(); onClose() }} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      className="h-[560px] grid-rows-[56px_minmax(0,1fr)] border border-border bg-card p-0 text-left text-sm text-foreground shadow-lg open:grid">
      <div className="flex min-w-0 items-center gap-2 border-b border-line-soft pr-2 pl-3">
        {tabs}<span className="flex-1" />
        <button type="button" aria-label="Close" onClick={onClose} className={ICON_BUTTON}><Icon name="close" className="size-4" /></button>
      </div>
      {body}
    </dialog>
  )
  return (
    <aside id={id} aria-label={NAME} data-region tabIndex={-1}
      style={over ? { width } : { gridColumn: 3, gridRow: '1 / span 2' }}
      className={cn('z-10 grid min-h-0 min-w-0 grid-rows-[48px_minmax(0,1fr)] border-l border-border bg-card outline-none', over ? 'absolute inset-y-0 right-0 shadow-lg' : 'relative')}>
      <div className="flex min-w-0 items-center gap-2 border-b border-border bg-side px-2">{tabs}</div>
      {body}
      <ResizeEdge label="Resize design, checks and versions" controls={id} value={width} min={PANELS.inspector.min} max={PANELS.inspector.max} grows="ArrowLeft" onChange={onWidth} />
    </aside>
  )
}
