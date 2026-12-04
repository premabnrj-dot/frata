import Link from 'next/link'
import type { Block, FaqItem, Shop } from '@/lib/frrata'
import { storeHref } from '@/lib/links'
import { Photo } from './photo'

/** A store page, block by block. Text is text: never HTML. A block kind this site doesn't know is skipped. Every link in it
 *  goes through `storeHref` (lib/links.ts): a link that is not a store path is shown as plain text. */
export function Blocks({ blocks, shop }: { blocks: Block[]; shop: Shop | null }) {
  return <>{blocks.map((b, i) => <One key={i} b={b} shop={shop} />)}</>
}
function One({ b, shop }: { b: Block; shop: Shop | null }) {
  switch (b.kind) {
    case 'heading': return b.level === 2 ? <h2>{b.text}</h2> : <h3>{b.text}</h3>
    case 'text': return <>{b.paragraphs?.map((p, i) => <p key={i}>{p.map((r, j) => {
      const t = r.bold ? <b>{r.text}</b> : r.italic ? <i>{r.text}</i> : r.text
      const href = storeHref(r.link, shop)
      return href ? <Link key={j} href={href} prefetch={false} className="ul">{t}</Link> : <span key={j}>{t}</span>
    })}</p>)}</>
    case 'image': return b.image ? <Photo image={b.image} sizes="(max-width: 640px) 100vw, 720px" /> : null
    case 'button': { const href = storeHref(b.link, shop); return href ? <Link className="btn" href={href} prefetch={false}>{b.label}</Link> : null }
    case 'questions': return <Questions items={b.items ?? []} shop={shop} />
    case 'group': return <div className="group"><Blocks blocks={b.blocks ?? []} shop={shop} /></div>
    case 'columns': return <div className="columns"><Blocks blocks={b.blocks ?? []} shop={shop} /></div>
    default: return null
  }
}
export function Questions({ items, shop }: { items: FaqItem[]; shop: Shop | null }) {
  return <div className="faq">{items.map((q, i) => {
    const policy = q.policy ? shop?.policies.find((p) => p.kind === q.policy)?.url : null
    return (
      <details key={i}><summary>{q.question}</summary>
        {policy ? <p><a href={policy} className="ul">Read the policy</a></p> : q.answer ? <p>{q.answer}</p> : null}</details>
    )
  })}</div>
}
