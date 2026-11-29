import type { ListFilter, ListQuery } from '@/domains/catalogue/list-query'

/** The tabs, in order: the key the address carries and the word the person reads. */
export const FILTERS: [ListFilter, string][] = [['all', 'All'], ['active', 'Active'], ['draft', 'Draft'], ['unlisted', 'Unlisted'], ['archived', 'Archived'], ['low', 'Low stock']]

/** What the list says when nothing is in it: the server's page and the live search say it alike. */
export function emptyWords(query: ListQuery): string {
  return query.q ? `No product matches “${query.q}”`
    : query.filter === 'low' ? 'No products are low on stock'
    : query.filter === 'all' ? 'Every product is archived'
    : `No ${FILTERS.find(([k]) => k === query.filter)![1].toLowerCase()} products`
}
