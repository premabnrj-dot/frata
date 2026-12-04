import { notFound } from 'next/navigation'
import { api, shop, type Faq } from '@/lib/frrata'
import { Questions } from '@/components/blocks'


/** The store's questions, answered from its own Settings. */
export default async function FaqPage() {
  const [f, s] = await Promise.all([api<Faq>('faq'), shop()])
  if (!f) notFound()
  return <div className="wrap prose"><h1>{f.title}</h1><Questions items={f.items} shop={s} /></div>
}
