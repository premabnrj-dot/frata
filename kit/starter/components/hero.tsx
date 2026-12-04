import Link from 'next/link'
import type { Block, Shop } from '@/lib/frrata'
import { storeHref } from '@/lib/links'
import { Blocks } from './blocks'
import { Photo } from './photo'

const OVER = new Set(['heading', 'text', 'button'])

/** The shop's `home` page, block by block. When it opens with a picture, that picture and the heading, words and button
 *  after it make the hero (words over the picture on a phone, beside it on a desktop); the rest follows as blocks.
 *  The hero's heading is the page's h1 (the shop's name, unseen, when the page has none). */
export function HomeBlocks({ blocks, shop }: { blocks: Block[]; shop: Shop | null }) {
  const first = blocks[0]
  if (first?.kind === 'image' && first.image) {
    const over: Block[] = []
    for (const b of blocks.slice(1)) { if (OVER.has(b.kind) && over.length < 3) over.push(b); else break }
    const rest = blocks.slice(1 + over.length)
    const heading = over.find((b) => b.kind === 'heading')
    return (
      <>
        <div className="hero">
          <div className="im"><Photo image={first.image} sizes="(max-width: 899px) 100vw, 55vw" priority /></div>
          <div className="tx">
            {heading ? null : <h1 className="sr-only">{shop?.name}</h1>}
            {over.map((b, i) => {
              if (b.kind === 'heading') return <h1 key={i}>{b.text}</h1>
              if (b.kind === 'text') return <p key={i}>{b.paragraphs?.flat().map((r) => r.text).join(' ')}</p>
              const href = storeHref(b.link, shop)
              return href ? <Link key={i} className="btn light" href={href} prefetch={false}>{b.label}</Link> : null
            })}
          </div>
        </div>
        {rest.length ? <div className="wrap prose"><Blocks blocks={rest} shop={shop} /></div> : null}
      </>
    )
  }
  return <div className="wrap prose"><h1 className="sr-only">{shop?.name}</h1><Blocks blocks={blocks} shop={shop} /></div>
}
