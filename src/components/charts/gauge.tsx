// =============================================================================
// FILE: src/components/charts/gauge.tsx — WHERE A NUMBER SITS AGAINST ITS TARGET AND ITS LIMIT (Admin › Speed, mockup
// docs/mockups/2026-11-29-admin-speed.html § 1 `.gauge`). A 10 px bar in three tints (inside the target, up to the limit,
// past it), a thin mark at the target and at the limit, and a 3 px mark at the value. The bar runs to 1.6 × the limit.
// The words say the same (the label), so the drawing is a picture of them (Neel: never colour alone).
// =============================================================================

const pct = (v: number, max: number) => Math.min(100, Math.max(0, (v / max) * 100))

export function Gauge({ value, good, limit, label }: { value: number; good: number; limit: number; label: string }) {
  const max = limit * 1.6
  const g = pct(good, max), l = pct(limit, max)
  return (
    <div role="img" aria-label={label} className="relative h-2.5">
      <div className="flex h-full overflow-hidden rounded-full">
        <i className="bg-ok" style={{ width: `${g}%` }} />
        <i className="bg-warn" style={{ width: `${l - g}%` }} />
        <i className="bg-danger" style={{ width: `${100 - l}%` }} />
      </div>
      <b className="absolute -top-[3px] h-4 w-px bg-muted-foreground" style={{ left: `${g}%` }} />
      <b className="absolute -top-[3px] h-4 w-px bg-muted-foreground" style={{ left: `${l}%` }} />
      <i className="absolute -top-[3px] h-4 w-[3px] rounded-xs bg-foreground" style={{ left: `${Math.min(98, pct(value, max))}%` }} />
    </div>
  )
}
