'use client'

import { Check, ChevronDown } from 'lucide-react'
import { useId, useRef } from 'react'
import { cn } from '@/lib/utils'
import { placeUnder } from './anchor'
import { button } from './button'

// =============================================================================
// FILE: src/components/ui/menu.tsx
//
// "MORE": everything but a record's one primary action (design-language § Work
// queues 3). A native popover (Esc and a tap outside close it, top layer) with
// menu semantics: ↑ ↓ Home End move, Enter or Space runs, focus goes to the
// first item on open and back to the button on close. An item that does not
// apply is left out, not greyed: a disabled item explains nothing.
// =============================================================================

export type MenuItem = { label: string; onSelect: () => void; danger?: boolean; /** The current choice of a picker: drawn with a tick. */ checked?: boolean
  /** Its key, drawn at the row's end (Studio's ⋯: "Hide chat [") */ keys?: string } | { label: string; href: string; danger?: boolean; download?: boolean; /** Opens in a new tab. */ newTab?: boolean }

/** `variant`: the trigger's look (secondary by default; ghost for a quiet "More", Neel). `icon`: the trigger shows only
 * this, `label` becoming its accessible name (a saved view's ⋯); `framed` draws that icon button with the field edge
 * (a record's More, Admin SA1b as drawn). */
export function Menu({ label = 'More', items, align = 'end', size, variant = 'secondary', icon, framed = false, chevron = true, trigger: triggerClass }: { label?: string; framed?: boolean; items: MenuItem[]; align?: 'start' | 'end'; size?: 'sm'; variant?: 'secondary' | 'ghost'; icon?: React.ReactNode
  /** The ⌄ after the word; a plain "More" link drops it (Neel product editor, as drawn). */
  chevron?: boolean
  /** The trigger's own classes, over the variants (the Studio screen's icon buttons and its pages' switch). */
  trigger?: string}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  if (!items.length) return null
  const entries = () => [...(pop.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
  const move = (by: number | 'first' | 'last') => {
    const all = entries(); if (!all.length) return
    const at = all.indexOf(document.activeElement as HTMLElement)
    const next = by === 'first' ? 0 : by === 'last' ? all.length - 1 : (at + by + all.length) % all.length
    all[next]!.focus()
  }
  // Focus goes back to More only when the person closed the menu from it (Esc, or a choice) — never after a
  // click into a field, a Tab onward, or an item that opens a dialog of its own (impact review 2026-11-07).
  const back = useRef(false)
  const close = (returnFocus = true) => { back.current = returnFocus; pop.current?.hidePopover() }
  const itemClass = (danger?: boolean) => cn('flex min-h-11 w-full items-center rounded-md px-2.5 text-left text-sm md:min-h-9 hover:bg-accent focus-visible:bg-accent', danger && 'text-danger-text')
  return (
    <>
      <button ref={trigger} type="button" popoverTarget={id} aria-haspopup="menu" aria-expanded={false} aria-controls={id}
        aria-label={icon ? label : undefined} className={triggerClass ?? (icon ? (framed ? 'relative inline-grid size-8 place-items-center rounded-md border border-edge bg-card text-muted-foreground shadow-sm after:absolute after:-inset-1.5 hover:bg-accent hover:text-foreground md:after:inset-0'
          : 'relative inline-grid size-6 place-items-center rounded-sm text-muted-foreground after:absolute after:-inset-2.5 hover:bg-accent hover:text-foreground md:after:inset-0') : button({ variant, size }))}>
        {icon ?? <>{label}{chevron ? <ChevronDown aria-hidden className="size-4" /> : null}</>}
      </button>
      <div ref={pop} id={id} popover="auto" data-pop="menu" role="menu" aria-label={label}
        // Said before it shows (beforetoggle is synchronous), so a screen reader never hears a stale state.
        onBeforeToggle={(e) => trigger.current?.setAttribute('aria-expanded', String((e as unknown as ToggleEvent).newState === 'open'))}
        onToggle={(e) => {
          const open = (e as unknown as ToggleEvent).newState === 'open'
          // The popover is shown by the time toggle fires: focus the first item in the same frame (no lag to type into).
          if (open && trigger.current) { placeUnder(trigger.current, e.currentTarget, align); move('first') }
          else { if (back.current) trigger.current?.focus(); back.current = false }
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
          else if (e.key === 'Home') { e.preventDefault(); move('first') }
          else if (e.key === 'End') { e.preventDefault(); move('last') }
          else if (e.key === 'Escape') back.current = true // the popover closes itself on Esc
          else if (e.key === 'Tab') close(false)
        }}
        className="min-w-55 rounded-lg border border-border bg-popover p-1.5 text-popover-foreground shadow-md">
        {items.map((it, i) => [it.danger && i > 0 && !items[i - 1]!.danger ? <hr key={`${it.label}-rule`} aria-hidden="true" className="my-1.5 border-line-soft" /> : null, 'href' in it
          ? <a key={it.label} role="menuitem" href={it.href} download={it.download || undefined} target={it.newTab ? '_blank' : undefined} rel={it.newTab ? 'noopener noreferrer' : undefined} tabIndex={-1} className={itemClass(it.danger)} onClick={() => close(false)}>{it.label}</a>
          : <button key={it.label} type="button" role="menuitem" tabIndex={-1} className={itemClass(it.danger)} // Focus to More FIRST (the menu is still open, so this cannot race a dialog the item opens): a dialog
            // opened next returns focus to More when it closes.
            onClick={() => { back.current = false; trigger.current?.focus(); pop.current?.hidePopover(); it.onSelect() }}
            aria-current={it.checked ? 'true' : undefined} aria-keyshortcuts={it.keys}><span className="flex-1">{it.label}</span>{it.checked ? <Check aria-hidden className="size-4 text-muted-foreground" /> : null}
            {it.keys ? <kbd aria-hidden="true" className="rounded-xs border border-b-2 border-border px-1.5 text-kbd text-muted-foreground">{it.keys}</kbd> : null}</button>])}
      </div>
    </>
  )
}
