/** The customizer while it opens: its own frame is the editor, so a still grey panel beside the canvas, no words. */
export default function Loading() {
  return (
    <div data-loading="" aria-busy="true" aria-label="Loading" className="grid min-h-dvh grid-cols-[320px_minmax(0,1fr)]">
      <div aria-hidden="true" className="space-y-3 border-r border-line-soft p-4">{[60, 100, 100, 70, 100].map((w, i) => <i key={i} className="block h-3 rounded-sm bg-line-soft" style={{ width: `${w}%` }} />)}</div>
      <div aria-hidden="true" className="bg-sunk" />
    </div>
  )
}
