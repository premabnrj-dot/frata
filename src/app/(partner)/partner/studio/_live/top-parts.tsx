'use client'

import Link from 'next/link'
import { Icon } from '@/components/icons/icon'
import { STUDIO_ICONS } from '@/components/icons/studio-icons'
import { Menu, type MenuItem } from '@/components/ui/menu'
import { ICON_BUTTON } from '@/components/ui/panel-rail'
import { Tabs } from '@/components/ui/tabs'
import { panelName, type MoreItem, type Notice, type Page, type TopRow as TopRowSpec } from '@/domains/studio/screen'
import { cn } from '@/lib/utils'

// The top row's switches and menus (Studio screen mockup 2026-12-02 `.hp`): the website's pages (the first four as tabs,
// the rest in a menu at their end; the preview follows the tab: owner call 4), Phone or Computer (Phone first: owner
// call 5), ⋯ with what the row has no room for (src/domains/studio/screen.ts topRow), the panel's button with its count
// or dot, and the phone's Chat or Website. Drawn on the server; their script loads after the first paint (the page's
// script pin): the chat's box, outside this file, is ready first.

type Device = 'phone' | 'computer'

export function PageTabs({ base, controls, tabs, rest, path, onGo }: { base: string; controls: string; tabs: Page[]; rest: Page[]; path: string; onGo: (path: string) => void }) {
  return (
    <div className="flex min-w-0 items-center gap-1">
      <Tabs base={base} label="Page" variant="switch" controls={controls} value={tabs.some((p) => p.path === path) ? path : ''} onChange={onGo} className="min-w-0 shrink overflow-x-auto"
        tabs={tabs.map((p) => ({ id: p.path, label: <span className="max-w-32 truncate">{p.label}</span> }))} />
      {rest.length ? <Menu label="More pages" variant="ghost" size="sm" items={rest.map((p) => ({ label: p.label, checked: p.path === path, onSelect: () => onGo(p.path) }))} /> : null}
    </div>
  )
}

export function DeviceTabs({ base, controls, device, onDevice }: { base: string; controls: string; device: Device; onDevice: (d: Device) => void }) {
  return <Tabs base={base} label="Device" variant="switch" controls={controls} value={device} onChange={onDevice} tabs={[{ id: 'phone', label: 'Phone' }, { id: 'computer', label: 'Computer' }]} />
}

export function MoreMenu({ items, chatFolded, previewOnly, device, link, onFold, onPreviewOnly, onKeys, onDevice }: {
  items: readonly MoreItem[]; chatFolded: boolean; previewOnly: boolean; device: Device; link: string | null
  onFold: () => void; onPreviewOnly: () => void; onKeys: () => void; onDevice: (d: Device) => void
}) {
  // With Preview only on, one "Show chat" (from \), never two items of the same words.
  const all = items.flatMap((m): MenuItem[] => {
    switch (m) {
      case 'hideChat': return previewOnly ? [] : [{ label: chatFolded ? 'Show chat' : 'Hide chat', keys: '[', onSelect: onFold }]
      case 'previewOnly': return [{ label: previewOnly ? 'Show chat' : 'Preview only', keys: '\\', onSelect: onPreviewOnly }]
      case 'keys': return [{ label: 'Show shortcuts', keys: '?', onSelect: onKeys }]
      case 'device': return [{ label: 'Phone', checked: device === 'phone', onSelect: () => onDevice('phone') }, { label: 'Computer', checked: device === 'computer', onSelect: () => onDevice('computer') }]
      case 'open': return link ? [{ label: 'Open preview in a new tab', href: link, newTab: true }] : []
    }
  })
  return <Menu label="More" icon={<Icon name={STUDIO_ICONS.more} className="size-4" />} trigger={ICON_BUTTON} items={all} />
}

/** The phone's foot (owner call 8): Chat or Website. */
export function ViewTabs({ base, view, onView }: { base: string; view: 'chat' | 'site'; onView: (v: 'chat' | 'site') => void }) {
  return <Tabs base={base} label="View" variant="switch" size="lg" controls={null} value={view} onChange={onView} tabs={[{ id: 'chat', label: 'Chat' }, { id: 'site', label: 'Website' }]} />
}

/** The top row (mockup `.hc`, `.hp`; at 390 `.hph`): back and the store over the chat; the pages, the version tag (the one
 *  status in the row), Phone or Computer, the new tab, the panel's button with its mark, and ⋯. What the row holds at
 *  this width is `row` (src/domains/studio/screen.ts topRow). */
export function TopRow(p: {
  base: string; previewId: string; panelId: string; phone: boolean; row: TopRowSpec; chatHidden: boolean; store: string
  pages: { tabs: Page[]; rest: Page[] }; path: string; onGo: (path: string) => void
  tag: { words: string; working: boolean } | null; device: Device; onDevice: (d: Device) => void; link: string | null
  notice: Notice | null; pulse: boolean; onPulsed: () => void; open: boolean; onToggle: () => void; toggleRef: React.RefObject<HTMLButtonElement | null>
  chatFolded: boolean; previewOnly: boolean; onFold: () => void; onPreviewOnly: () => void; onKeys: () => void
}) {
  const { notice, phone } = p
  const head = 'flex min-w-0 items-center gap-2 border-b border-border bg-side px-2'
  const back = <Link href="/partner" aria-label="Back to Clients" className={ICON_BUTTON}><Icon name="back" className="size-4" /></Link>
  const tag = p.tag
    ? <span data-version-tag={p.tag.working ? 'building' : 'shown'} className={cn('relative inline-flex shrink-0 items-center overflow-hidden rounded-full px-2.5 text-small font-medium whitespace-nowrap leading-5',
        p.tag.working ? 'bg-info text-info-text' : 'bg-line-soft text-muted-foreground')}>
        {p.tag.words}{p.tag.working ? <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden"><span data-run="" className="absolute inset-0" /></span> : null}
      </span>
    : null
  const open = p.link
    ? <a href={p.link} target="_blank" rel="noopener noreferrer" aria-label="Open preview in a new tab" className={ICON_BUTTON}><Icon name="external" className="size-4" /></a>
    : null
  const mark = notice && !p.open
    ? <span key={notice.id} aria-hidden="true" data-pulse={p.pulse ? '' : undefined} data-mark={notice.kind}
        onAnimationEnd={(e) => { if (e.animationName === 'studio-pulse') p.onPulsed() }}
        className={cn('absolute rounded-full border-2 border-side', notice.kind === 'fix'
          ? 'box-content grid h-4 min-w-4 place-items-center bg-warn-mark px-1 text-kbd leading-none font-semibold text-on-warn-mark tabular-nums [--pulse-ring:var(--warn-ring)]'
          : 'size-3 bg-danger-mark [--pulse-ring:var(--danger-ring)]',
          notice.kind === 'fix' ? (phone ? 'top-2 right-1.5' : 'top-0.5 right-0') : (phone ? 'top-2.5 right-2.5' : 'top-1.5 right-1.5'))}>
        {notice.kind === 'fix' && notice.count > 0 ? notice.count : null}
      </span>
    : null
  const panel = (
    <button ref={p.toggleRef} type="button" aria-label={panelName(p.open, notice)} aria-expanded={p.open} aria-controls={p.open ? p.panelId : undefined} onClick={p.onToggle} className={cn(ICON_BUTTON, 'aria-expanded:bg-sunk aria-expanded:text-foreground')}>
      <Icon name={STUDIO_ICONS.inspector} className="size-4" />{mark}
    </button>
  )
  if (phone) return <header className={cn(head, 'col-start-1 row-start-1')}>{back}<span className="min-w-0 flex-1 truncate font-semibold">{p.store}</span>{tag}{open}{panel}</header>
  return (
    <>
      {p.chatHidden ? null : <div className={cn(head, 'col-start-1 row-start-1 border-r')}>{back}<span className="min-w-0 flex-1 truncate font-semibold">{p.store}</span></div>}
      <header className={cn(head, 'relative col-start-2 row-start-1')}>
        {p.chatHidden ? <>{back}<span className="max-w-40 shrink-0 truncate font-semibold">{p.store}</span></> : null}
        <PageTabs base={`${p.base}-page`} controls={p.previewId} tabs={p.pages.tabs} rest={p.pages.rest} path={p.path} onGo={p.onGo} />
        <span className="flex-1" />{tag}
        {p.row.row.includes('device') ? <DeviceTabs base={`${p.base}-device`} controls={p.previewId} device={p.device} onDevice={p.onDevice} /> : null}
        {p.row.row.includes('open') ? open : null}
        {panel}
        <MoreMenu items={p.row.more} chatFolded={p.chatFolded} previewOnly={p.previewOnly} device={p.device} link={p.link}
          onFold={p.onFold} onPreviewOnly={p.onPreviewOnly} onKeys={p.onKeys} onDevice={p.onDevice} />
      </header>
    </>
  )
}
