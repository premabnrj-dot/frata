import type { Shop } from '@/lib/frrata'
import { shortDate } from '@/lib/format'
import { Icon } from './icons'

/** The shop is not taking orders (paused, or not open yet): one band above the header says so. Add to bag is hidden then
 *  (`canOrder`). The API says to show the store as closed unless its status is "open". */
export const canOrder = (s: Shop | null) => s?.status === 'open'

export function StatusBand({ shop }: { shop: Shop | null }) {
  if (!shop || canOrder(shop)) return null
  const words = shop.status === 'opening_soon' ? 'Opening soon. Orders are not open yet.' : shop.pause?.to ? `We’re taking a short break — back on ${shortDate(shop.pause.to)}` : 'We’re taking a short break'
  return <div className="band" role="status"><Icon name="pause" />{words}</div>
}
