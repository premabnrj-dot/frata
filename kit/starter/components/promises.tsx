import type { Shop } from '@/lib/frrata'
import { deliveryLine, returnsLine } from '@/lib/words'
import { Icon, type IconName } from './icons'

/** The shop's promises as the shop sets them: pay on delivery, delivery days, returns. A promise it doesn't make isn't drawn. */
export function Promises({ shop }: { shop: Shop }) {
  const items: [IconName, string][] = []
  if (shop.payOnDelivery.on) items.push(['cash', 'Pay on delivery'])
  const d = deliveryLine(shop)
  if (d) items.push(['truck', d])
  const r = returnsLine(shop)
  if (r) items.push(['return', r])
  if (!items.length) return null
  return <div className="proms">{items.map(([icon, words]) => <div className="prom" key={icon}><Icon name={icon} size={24} /><span>{words}</span></div>)}</div>
}
