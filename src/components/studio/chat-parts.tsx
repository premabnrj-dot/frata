import { cn } from '@/lib/utils'

// The chat's parts (Studio screen mockup 2026-12-02, owner-approved: `.me`, `.ag`, `.steps`, `.stop`). The person's
// message sits on the tint at the right; the agent's reply is plain text, no name and no card (the request's five steps:
// ./steps.tsx); a limit or a failure is a card with its edge in the state's colour, one title, one line, one action.

export function Agent({ children, writing = false }: { children: React.ReactNode; writing?: boolean }) {
  return (
    <div className="max-w-[92%] whitespace-pre-wrap">
      {children}{writing ? <span aria-hidden="true" data-caret="" className="ml-0.5 inline-block h-3.75 w-0.5 bg-info-mark align-text-bottom" /> : null}
    </div>
  )
}

export function Person({ children }: { children: React.ReactNode }) {
  return <p className="max-w-[85%] self-end rounded-lg bg-select px-2.75 py-1.75 whitespace-pre-wrap">{children}</p>
}

/** A limit reached (warn), a request that could not finish or a build that did not (bad). */
export function StopCard({ tone, title, line, action }: { tone: 'warn' | 'bad'; title: string; line?: string; action?: React.ReactNode }) {
  return (
    // In the chat, said through the feed's polite region (never an alert: § Feedback).
    <div className={cn('grid gap-1 rounded-lg border bg-card px-3 py-2.5', tone === 'warn' ? 'border-warn-mark' : 'border-danger-mark')}>
      <b className="font-semibold">{title}</b>
      {line ? <span className="text-muted-foreground">{line}</span> : null}
      {action ? <div className="mt-1 flex gap-1.5">{action}</div> : null}
    </div>
  )
}
