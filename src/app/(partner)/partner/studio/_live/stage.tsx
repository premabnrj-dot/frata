import { cn } from '@/lib/utils'

// The preview (Studio screen mockup 2026-12-02 `.pv`): the store alone in a frame at a shopper's phone (375) or a
// computer's width (up to 1040), on the sunk ground; while a build runs, a 2 px line moves across its top. On a phone
// the frame fills the width and the page tabs sit above it.
//
// What it frames (owner 2026-12-04, "Link today, own address later"; frameSrc in src/domains/studio/screen.ts): the site's
// ready preview, exactly its own preview origin (`site-<8>-…-frrata-sites.vercel.app`) plus the picked path, once one
// exists; until then the old store-only preview, `/console/studio-preview`. V2a 1b's own preview address replaces the link.
//
// sandbox="allow-same-origin" and nothing else, for both: no scripts (so allow-same-origin can't be used to lift the
// sandbox; a Next site's server HTML renders without them), no forms (no action can run), no popups, no top navigation
// (the frame can never move Studio's own window). A link moves only this frame. The old preview is same origin so its
// loads carry the sign-in (requireStudio) and the screen can read the store's header links for its page tabs; the site's
// preview is another origin, so the screen reads nothing from it (Home only; a tab still moves the frame by address).
// The referrer stays home (same-origin). CSP: /partner/studio's frame-src is 'self' and https://*.vercel.app only
// (src/lib/security-headers.ts studioFrameSrc). What is lost: the site's own scripts (a bag drawer, swipe galleries)
// don't run here; layout, brand and content, which Studio changes, all show.

export function Stage({ id, src, frame, onLoad, device, phone, building, label, pages, hidden, className }: {
  /** The frame's first address (frameSrc): it changes only when the shown preview does; a page tab moves the frame itself. */
  src: string
  id: string; frame: React.RefObject<HTMLIFrameElement | null>; onLoad: () => void; device: 'phone' | 'computer'; phone: boolean
  /** A build running: the line across the top, named by the version tag's words. */
  building: boolean; label: string
  pages: React.ReactNode; hidden: boolean; className?: string
}) {
  return (
    <main id={id} aria-label="Preview" data-region tabIndex={-1} hidden={hidden}
      className={cn('relative grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] bg-sunk outline-none', className)}>
      {building
        ? <span role="progressbar" aria-label={label} className="absolute inset-x-0 top-0 z-[2] h-0.5 overflow-hidden bg-info"><span data-run="band" className="absolute inset-0" /></span>
        : null}
      {pages ?? <span />}
      <div className={cn('grid min-h-0 justify-items-center overflow-auto', phone ? 'pt-2.5' : 'p-4.5')}>
        <div data-device={device} className={cn('h-full overflow-hidden bg-card', phone ? 'w-full' : 'rounded-lg border border-border',
          !phone && (device === 'phone' ? 'w-[375px]' : 'w-full max-w-[1040px]'))}>
          <iframe ref={frame} title="Website preview" src={src} sandbox="allow-same-origin" referrerPolicy="same-origin" onLoad={onLoad} className="block h-full w-full border-0 bg-card" />
        </div>
      </div>
    </main>
  )
}
