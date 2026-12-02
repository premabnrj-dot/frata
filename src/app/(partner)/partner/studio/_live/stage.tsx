import { cn } from '@/lib/utils'

// The preview (Studio screen mockup 2026-12-02 `.pv`): the store alone in a frame at a shopper's phone (375) or a
// computer's width (up to 1040), on the sunk ground; while a build runs, a 2 px line moves across its top. On a phone
// the frame fills the width and the page tabs sit above it.
//
// The store alone (owner 2026-11-23), never the console. sandbox="allow-same-origin" and nothing else: no scripts (so
// allow-same-origin can't be used to lift the sandbox), no forms (no console action can run), no popups, no top
// navigation (the frame can never move Studio's own window). A link moves only this frame, and only within the preview:
// every console and Admin page refuses to be framed. Same origin so the frame's own page loads carry the sign-in
// (requireStudio), and so the screen can read the store's own header links for its page tabs. What is lost: the store's
// own scripts (the bag drawer, swipe galleries) don't run here; layout, brand and content, which Studio changes, all show.

export const PREVIEW_BASE = '/console/studio-preview'

export function Stage({ id, frame, onLoad, device, phone, building, label, pages, hidden, className }: {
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
        <div data-device={device} className={cn('h-full overflow-hidden bg-card', phone ? 'w-full' : 'rounded-lg border border-border shadow-sm',
          !phone && (device === 'phone' ? 'w-[375px]' : 'w-full max-w-[1040px]'))}>
          <iframe ref={frame} title="Store preview" src={PREVIEW_BASE} sandbox="allow-same-origin" referrerPolicy="same-origin" onLoad={onLoad} className="block h-full w-full border-0 bg-card" />
        </div>
      </div>
    </main>
  )
}
