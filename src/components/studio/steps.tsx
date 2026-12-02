import { askedBuild, progressOf, repliedSince, type Progress, type ProgressInput } from '@/domains/studio/steps'
import { cn } from '@/lib/utils'

// The request's progress in the chat (Studio screen mockup 2026-12-02 `.steps`, owner-approved): Thinking, Writing,
// Building, Checking, Ready on one row; the track, the part done, and a band moving along the step running (the working
// colour is the info blue: owner call 6). Loaded with next/dynamic from studio-app.tsx (the page's script pin).

const CELL: Record<Progress['cells'][number]['state'], { word: string; dot: string }> = {
  done: { word: 'text-muted-foreground', dot: 'border-neutral-mark bg-neutral-mark' },
  now: { word: 'font-medium text-info-text', dot: 'border-info-mark bg-info ring-4 ring-info' },
  next: { word: 'text-muted-foreground', dot: 'border-edge bg-card' },
  ok: { word: 'font-medium text-ok-text', dot: 'border-ok-mark bg-ok-mark' },
  fix: { word: 'font-medium text-warn-text', dot: 'border-warn-mark bg-warn-mark' },
  bad: { word: 'font-medium text-danger-text', dot: 'border-danger-mark bg-danger-mark' },
}

/** The request's progress (mockup `.steps`): Thinking, Writing, Building, Checking, Ready on one row; the track, the
 *  part done, and a band moving along the step running. Said as a status (its label, in words a screen reader hears when it changes), never step by step. */
export function Steps({ turn, lines, work, card }: Pick<ProgressInput, 'turn' | 'card'> & {
  lines: readonly { kind: string; seq: number }[]; work: readonly { words: string }[]
}) {
  const p = progressOf({ turn, card, replied: repliedSince(lines), built: askedBuild(work) })
  if (!p) return null
  const done = p.end && p.end !== 'bad' ? 80 : p.at * 20
  return (
    <div role="status" data-steps={p.end ?? p.cells[p.at]!.words} className="relative grid grid-cols-5 pt-0.5 tabular-nums">
      <span className="sr-only">{p.label}</span>
      <span aria-hidden="true" className="absolute top-1.5 right-[10%] left-[10%] h-0.5 rounded-xs bg-line-soft" />
      <span aria-hidden="true" style={{ width: `${done}%` }} className="absolute top-1.5 left-[10%] h-0.5 rounded-xs bg-neutral-mark" />
      {p.end ? null : <span aria-hidden="true" style={{ left: `${10 + p.at * 20}%` }} className="absolute top-1.5 h-0.5 w-[20%] overflow-hidden rounded-xs"><span data-run="" className="absolute inset-0" /></span>}
      {p.cells.map((c, i) => (
        <span key={i} aria-hidden="true" className={cn('relative grid justify-items-center gap-1 text-small', CELL[c.state].word)}>
          <i className={cn('size-2.5 rounded-full border-2', CELL[c.state].dot)} />{c.words}
        </span>
      ))}
    </div>
  )
}

