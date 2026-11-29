'use client'

import { InfoTip } from '@/components/ui/info-tip'
import { FieldError, errorId } from '@/components/ui/field-error'
import { ChipInput } from '@/components/ui/chip-input'
import { Switch } from '@/components/ui/switch'
import { PINCODE_SHAPE } from '@/domains/signup/slug'
import { STATES, STATE_CODE } from '@/domains/checkout/states'
import type { Field, Values } from '@/domains/settings/sections'

// One settings field as the form draws it: Settings' form and Policies' form (S5a·4) share it.

/** "(optional)" only where a field can really be left empty; a dropdown or a number always holds a value. */
const CAN_BE_BLANK = new Set(['text', 'textarea', 'email', 'phone', 'gstin', 'pincodes'])

export function FieldInput({ f, value, error, onChange, locked, after }: { f: Field; value: Values[string] | undefined; error?: string; onChange: (v: string | boolean) => void
  /** A line under the field (the PIN suggestion). */
  after?: React.ReactNode
  /** Held off for a reason another field gives (said under it). */
  locked?: string }) {
  const id = `f-${f.key}`
  const described = `${id}-h`
  const base = 'w-full rounded-md border border-input bg-card px-3 text-sm aria-invalid:border-danger-text'
  // Only an error or a limit/money/legal line is said under the field; detail is behind the (i). The error takes the
  // hint's place (its own <FieldError>, the mark and the words).
  const help = error ? <FieldError name={id} message={error} /> : f.hint ? <p id={described} className="text-xs text-muted-foreground">{f.hint}</p> : null
  const marks = { 'aria-invalid': !!error || undefined, 'aria-describedby': error ? errorId(id) : f.hint ? described : undefined }
  const tip = f.tip ? <InfoTip about={f.label.toLowerCase()}>{f.tip}</InfoTip> : null
  if (f.kind === 'switch') {
    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <span className="flex flex-col"><span className="flex items-center"><label htmlFor={id} className="text-sm font-medium">{f.label}</label>{tip}</span>{f.hint ? <span className="text-label text-muted-foreground">{f.hint}</span> : null}</span>
          <Switch id={id} on={!locked && value === true} disabled={!!locked} onChange={(v) => onChange(v)} />
        </div>
        {locked && <p className="text-xs text-muted-foreground">{locked}</p>}
      </div>
    )
  }
  if (f.kind === 'radio') {
    return (
      <fieldset className="space-y-1.5 sm:col-span-2">
        <legend className="sr-only">{f.label}</legend>
        <div role="radiogroup" aria-label={f.label} {...marks} tabIndex={error ? -1 : undefined} className="grid gap-2 sm:grid-cols-3">
          {f.options!.map(([o, l]) => {
            const on = value === o
            return (
              <button key={o} id={on ? id : undefined} type="button" role="radio" aria-checked={on} onClick={() => onChange(o)}
                className={`flex items-start gap-3 rounded-lg border p-3 text-left transition-[border-color,box-shadow] duration-fast ${on ? 'border-foreground shadow-[inset_0_0_0_1px_var(--color-foreground)]' : 'border-border hover:border-input'}`}>
                <span aria-hidden="true" className={`mt-0.5 size-4 shrink-0 rounded-full border-2 ${on ? 'border-[5px] border-foreground' : 'border-input'}`} />
                <span><span className="block text-sm font-medium">{l}</span>{f.notes?.[o] && <span className="block text-xs text-muted-foreground">{f.notes[o]}</span>}</span>
              </button>
            )
          })}
        </div>
        {help}
      </fieldset>
    )
  }
  if (f.kind === 'segmented') {
    return (
      <div className={`space-y-1 ${f.wide ? 'sm:col-span-2' : ''}`}>
        <div className="flex items-center"><span id={`${id}-l`} className="text-sm font-medium">{f.label}</span>{tip}</div>
        <div role="radiogroup" aria-labelledby={`${id}-l`} {...marks} tabIndex={error ? -1 : undefined} className="inline-flex max-w-full flex-wrap gap-0.5 rounded-lg bg-muted p-0.5">
          {f.options!.map(([o, l]) => (
            <button key={o} id={value === o ? id : undefined} type="button" role="radio" aria-checked={value === o} onClick={() => onChange(o)}
              className={`min-h-9 rounded-md px-3 text-sm font-medium transition-[background-color,color] duration-fast ${value === o ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>{l}</button>
          ))}
        </div>
        {help}
      </div>
    )
  }
  const common = { id, ...marks }
  const v = typeof value === 'string' ? value : ''
  let input: React.ReactNode
  if (f.kind === 'pincodes') {
    const list = v.split(/[\s,]+/).filter(Boolean)
    return (
      <div className="space-y-2">
        <div className="flex items-center"><label htmlFor={id} className="text-sm font-medium">{f.label}</label>{tip}</div>
        <ChipInput id={id} values={list} onChange={(next) => onChange(next.join(', '))} bad={(p) => !PINCODE_SHAPE.test(p)}
          describedBy={marks['aria-describedby']} invalid={!!error} />
        {help}
        {after}
      </div>
    )
  }
  if (f.kind === 'textarea') input = <textarea {...common} rows={3} maxLength={f.max} value={v} onChange={(e) => onChange(e.target.value)} className={`${base} py-2`} />
  else if (f.kind === 'state') input = <select {...common} value={v} onChange={(e) => onChange(e.target.value)} className={`${base} h-11 md:h-9`}><option value="">Choose</option>{STATES.map((st) => <option key={st} value={STATE_CODE[st]}>{st}</option>)}</select>
  else if (f.kind === 'select') input = <select {...common} value={v} onChange={(e) => onChange(e.target.value)} className={`${base} h-11 md:h-9`}>{f.options!.map(([o, l]) => <option key={o} value={o}>{l}</option>)}</select>
  else {
    const numeric = f.kind === 'rupees' || f.kind === 'days' || f.kind === 'hsn'
    input = (
      <div className="flex items-center gap-1.5">
        {/* A rupee field's label ends ", ₹" (Settings board): no second ₹ beside the box. */}
        {f.kind === 'phone' && <span className="text-sm text-muted-foreground">+91</span>}
        <input {...common} value={v} maxLength={f.max} onChange={(e) => onChange(e.target.value)}
          type={f.kind === 'email' ? 'email' : 'text'} inputMode={numeric ? 'numeric' : f.kind === 'phone' ? 'tel' : f.kind === 'email' ? 'email' : undefined}
          autoCapitalize={f.kind === 'gstin' ? 'characters' : undefined}
          className={`${base} h-11 md:h-9 ${f.kind === 'gstin' ? 'font-mono' : numeric || f.kind === 'phone' ? 'font-num' : ''}`} />
      </div>
    )
  }
  return (
    <div className={`space-y-1 ${f.wide ? 'sm:col-span-2' : ''}`}>
      <div className="flex items-center"><label htmlFor={id} className="text-sm font-medium">{f.label}{!f.required && CAN_BE_BLANK.has(f.kind) && <span className="font-normal text-muted-foreground"> (optional)</span>}</label>{tip}</div>
      {input}
      {help}
    </div>
  )
}
