'use client'

import { useRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

// =============================================================================
// FILE: src/components/ui/tabs.tsx — TABS OVER ONE AREA (Neel N2; WAI-ARIA tabs pattern).
// A tablist of buttons, each controlling its panel; ← → Home End move between tabs and select (automatic activation: the
// panels are cheap, already mounted). One tab is in the tab order (roving tabindex). Panels stay mounted (hidden), so what
// was typed survives a switch, and a field with a mistake can be shown by selecting its tab. For pages, use ViewTabs
// (links); these switch a part of one page. `line`: underline tabs over a panel's body (the Studio inspector, WB·3;
// mockup 2026-11-22 screen 1 `.tabs`), the chosen one in text with a 2 px neel line. `switch`: the Studio screen's one
// switch (mockup 2026-12-02 `.seg`, owner-approved): a grey track, the chosen one white with a hairline edge (it rests, so no shadow); pages, Phone or Computer,
// the panel's tabs and the phone's Chat or Website all use it. `size="lg"` fills its row (the phone's foot). A switch
// that moves another area (the preview, a region) passes `controls` with that area's id, or null for none.
// =============================================================================

export type Tab<T extends string> = { id: T; label: ReactNode }

/** `base`: one `useId()` from the caller, shared with its TabPanels so each tab names its panel and back. */
export function Tabs<T extends string>({ base, label, tabs, value, onChange, className, variant = 'segment', size = 'sm', controls }: {
  base: string; label: string; tabs: readonly Tab<T>[]; value: T; onChange: (v: T) => void; className?: string; variant?: 'segment' | 'line' | 'switch'
  /** `switch` only: lg fills its row with 44 px tabs. */
  size?: 'sm' | 'lg'
  /** The area every tab moves, when it is not a TabPanel of `base` (null: none). */
  controls?: string | null
}) {
  const line = variant === 'line'
  const sw = variant === 'switch'
  const list = useRef<HTMLDivElement>(null)
  const go = (i: number) => {
    const t = tabs[(i + tabs.length) % tabs.length]!
    onChange(t.id)
    requestAnimationFrame(() => list.current?.querySelector<HTMLButtonElement>(`#${CSS.escape(tabId(base, t.id))}`)?.focus())
  }
  const at = tabs.findIndex((t) => t.id === value)
  return (
    <div ref={list} role="tablist" aria-label={label} className={cn(line ? 'flex items-end gap-0.5' : sw ? (size === 'lg' ? 'grid w-full auto-cols-fr grid-flow-col gap-0.5 rounded-mid bg-line-soft p-0.5' : 'inline-flex shrink-0 gap-0.5 rounded-mid bg-line-soft p-0.5')
      : 'inline-flex gap-0.5 rounded-mid border border-line-soft bg-sunk p-[3px]', className)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') { e.preventDefault(); go(at + 1) }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1) }
        else if (e.key === 'Home') { e.preventDefault(); go(0) }
        else if (e.key === 'End') { e.preventDefault(); go(tabs.length - 1) }
      }}>
      {tabs.map((t) => (
        <button key={t.id} id={tabId(base, t.id)} type="button" role="tab" aria-selected={t.id === value} aria-controls={controls === undefined ? panelId(base, t.id) : controls ?? undefined}
          tabIndex={t.id === value || (at < 0 && t === tabs[0]) ? 0 : -1} onClick={() => onChange(t.id)}
          className={sw
            ? cn('inline-flex items-center gap-1.5 rounded-md border px-2.5 whitespace-nowrap transition-colors duration-fast ease-standard',
              size === 'lg' ? 'min-h-11 justify-center text-sm' : 'min-h-11 text-label md:min-h-7',
              t.id === value ? 'border-border bg-card font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')
            : line
            ? cn('inline-flex min-h-11 items-center gap-1.5 border-b-2 px-1.5 pt-2.5 pb-2 text-label whitespace-nowrap transition-colors duration-fast ease-standard',
              t.id === value ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')
            : cn('min-h-11 rounded-[calc(var(--r-mid)-3px)] px-3 text-label font-medium transition-colors duration-fast ease-standard md:min-h-[30px]',
              t.id === value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>{t.label}</button>
      ))}
    </div>
  )
}

const tabId = (base: string, id: string) => `${base}-tab-${id}`
const panelId = (base: string, id: string) => `${base}-panel-${id}`

/** A tab's panel: `const base = useId(); <Tabs base={base} …/> <TabPanel base={base} id="price" value={tab}>…`. */
export function TabPanel({ base, id, value, children, className }: { base: string; id: string; value: string; children: ReactNode; className?: string }) {
  return <div id={panelId(base, id)} role="tabpanel" aria-labelledby={tabId(base, id)} hidden={id !== value} tabIndex={0} className={className}>{children}</div>
}
