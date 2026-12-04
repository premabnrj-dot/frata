import type { Image } from '@/lib/frrata'
import { Icon } from './icons'
import { Photo } from './photo'

/** The product's photos: a scroll-snap track (swipe, or the arrows, which are anchors; dots under the photo on a phone,
 *  each slide marking its own) with a column of thumbnails beside it on a desktop. No script: each arrow and thumbnail points at a slide's id. One priority image (the first). */
export function Gallery({ images }: { images: Image[] }) {
  if (!images.length) return <div className="gal"><div className="im"><Photo image={null} sizes="100vw" /></div></div>
  const shown = images.slice(0, 12)
  return (
    <div className="gal" role="region" aria-roledescription="carousel" aria-label="Photos">
      {shown.length > 1 ? (
        <ul className="thumbs">
          {shown.map((im, i) => <li key={i}><a href={`#ph${i}`} aria-label={`Photo ${i + 1} of ${shown.length}`}><Photo image={im} sizes="64px" /></a></li>)}
        </ul>
      ) : null}
      <ol className="track">
        {shown.map((im, i) => (
          <li key={i} id={`ph${i}`} className="slide" aria-label={`Photo ${i + 1} of ${shown.length}`}>
            <div className="im"><Photo image={im} sizes="(max-width: 899px) 100vw, 50vw" priority={i === 0} /></div>
            {shown.length > 1 ? (
              <>
              <div className="dts" aria-hidden="true">{shown.map((_, n) => <i key={n} className={n === i ? 'on' : undefined} />)}</div>
              <div className="arrows">
                {i > 0 ? <a href={`#ph${i - 1}`} className="ib prev" aria-label="Previous photo"><Icon name="chev-l" /></a> : <span />}
                {i < shown.length - 1 ? <a href={`#ph${i + 1}`} className="ib next" aria-label="Next photo"><Icon name="chev-r" /></a> : <span />}
              </div>
              </>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  )
}
