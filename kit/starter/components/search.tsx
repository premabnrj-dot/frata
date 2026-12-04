import Link from 'next/link'
import type { MenuLink } from '@/lib/frrata'
import { Icon } from './icons'

/** Collection and menu titles the page already has, as the field's suggestions (a native <datalist>: no script, no extra read). */
export function suggestions(titles: string[]): string[] {
  return [...new Set(titles.map((t) => t.trim()).filter((t) => t.length >= 2 && t.length <= 60))].slice(0, 40)
}
export const menuTitles = (items: MenuLink[]): string[] => items.flatMap((m) => [m.label, ...menuTitles(m.children ?? [])])

/** The search field: a GET form to /search that works with no script. */
export function SearchBar({ q, options }: { q: string; options: string[] }) {
  return (
    <form className="sbar wrap" action="/search" method="get" role="search">
      <div className="fld">
        <Icon name="search" />
        <input type="search" name="q" defaultValue={q} placeholder="Search" aria-label="Search" minLength={2} maxLength={60} required autoComplete="off" enterKeyHint="search" list={options.length ? 'search-options' : undefined} />
        {q ? <Link href="/search" prefetch={false} className="ib" aria-label="Clear"><Icon name="close" size={16} /></Link> : null}
      </div>
      <button className="btn sm" type="submit">Search</button>
      {options.length ? <datalist id="search-options">{options.map((o) => <option key={o} value={o} />)}</datalist> : null}
    </form>
  )
}
