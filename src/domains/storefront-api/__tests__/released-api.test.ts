// A released Storefront API version only grows (spec § 7): every field it ever answered is still answered, with the same
// type, and stays required; an enum keeps every value it had. A new optional field, or a new enum value (documented as
// "unknown values may appear"), passes. A removal, a rename, a narrowing or a field turning optional fails: that is a
// new dated version. The snapshot is written once per version and changed only on purpose (UPDATE_API=<version>, which
// writes that version's file only, reviewed). S5a·5: one describe per version in API_VERSIONS; a version with a release
// date must have its snapshot; a version not released yet (VERSION_RELEASED null) is held to its predecessor only.
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import * as S2612 from '../2026-12/schemas'
import * as S2701 from '../2027-01/schemas'
import { openApi as openApi2612 } from '../2026-12/openapi'
import { openApi as openApi2701 } from '../2027-01/openapi'
import { API_VERSIONS, type ApiVersion } from '../versions'
import { VERSION_RELEASED } from '../admin-view'
import { SENTINELS } from '../../../../scripts/cost-sentinels.mjs'

type J = Record<string, unknown>
const of = (S: typeof S2612) => ({ Shop: S.Shop, Page: S.Page, Product: S.Product, Collections: S.Collections, CollectionPage: S.CollectionPage, Offers: S.Offers, Search: S.Search, Content: S.Content, StorePage: S.StorePage, Faq: S.Faq, Facets: S.Facets, FilterPage: S.FilterPage })
/** What each version answers, resource by resource, and its published description. */
const VERSIONS: Record<ApiVersion, { resources: Record<string, z.ZodType>; openApi: () => unknown }> = {
  '2026-12': { resources: of(S2612), openApi: openApi2612 },
  '2027-01': { resources: { ...of(S2701), Policies: S2701.Policies }, openApi: openApi2701 }, // S5a·6: policies
}
const shapes = (v: ApiVersion) => Object.fromEntries(Object.entries(VERSIONS[v].resources).map(([k, s]) => [k, z.toJSONSchema(s, { io: 'output' }) as J]))
const fileOf = (v: string) => join(__dirname, 'released', `${v}.json`)
const read = (v: string) => JSON.parse(readFileSync(fileOf(v), 'utf8')) as Record<string, J>

/** Problems with `next` as a successor of `old`, by path. */
export function narrowed(old: J, next: J, at = '$'): string[] {
  const out: string[] = []
  const oldAny = (old.anyOf ?? old.oneOf) as J[] | undefined, nextAny = (next.anyOf ?? next.oneOf) as J[] | undefined
  if (oldAny || nextAny) {
    const o = oldAny ?? [old], n = nextAny ?? [next]
    for (const [i, branch] of o.entries()) {
      const fits = n.some((b) => narrowed(branch, b, `${at}|${i}`).length === 0)
      if (!fits) out.push(`${at}: an alternative (${JSON.stringify(branch).slice(0, 60)}) is no longer answered`)
    }
    return out
  }
  const types = (t: unknown) => JSON.stringify([t].flat().filter((x) => x !== undefined).sort())
  if (types(old.type) !== types(next.type)) return [`${at}: type ${types(old.type)} → ${types(next.type)}`]
  if (Array.isArray(old.enum)) {
    const gone = (old.enum as unknown[]).filter((v) => !(next.enum as unknown[] | undefined)?.includes(v))
    if (gone.length) out.push(`${at}: enum lost ${gone.join(', ')}`)
  }
  if (old.const !== undefined && old.const !== next.const) out.push(`${at}: const changed`)
  if (old.type === 'object') {
    const op = (old.properties ?? {}) as Record<string, J>, np = (next.properties ?? {}) as Record<string, J>
    const nreq = new Set((next.required ?? []) as string[])
    for (const k of Object.keys(op)) {
      if (!(k in np)) { out.push(`${at}.${k}: removed`); continue }
      if (((old.required ?? []) as string[]).includes(k) && !nreq.has(k)) out.push(`${at}.${k}: no longer always answered`)
      out.push(...narrowed(op[k]!, np[k]!, `${at}.${k}`))
    }
  }
  if (old.type === 'array') {
    if (old.items && next.items && !Array.isArray(old.items)) out.push(...narrowed(old.items as J, next.items as J, `${at}[]`))
    if (Array.isArray(old.prefixItems)) (old.prefixItems as J[]).forEach((p, i) => out.push(...narrowed(p, ((next.prefixItems ?? []) as J[])[i] ?? {}, `${at}[${i}]`)))
  }
  return out
}

/** Problems with `current` as a successor of `before`, resource by resource. */
const lostFrom = (before: Record<string, J>, current: Record<string, J>) =>
  Object.entries(before).flatMap(([k, s]) => (current[k] ? narrowed(s, current[k]!, k) : [`${k}: resource removed`]))

for (const [i, v] of API_VERSIONS.entries()) {
  const released = VERSION_RELEASED[v]
  const before = i > 0 ? API_VERSIONS[i - 1]! : null
  describe(`version ${v} (${released ? `released ${released}` : 'not released'}) only grows (spec § 7)`, () => {
    if (released) it('every field it answered is still answered, the same', () => {
      const current = shapes(v)
      // A missing snapshot fails (api-contract review 8): it is written only on purpose, and never over a narrowing
      // (api-contract review 2026-11-16 B3: writing first and comparing after proved nothing). UPDATE_API names the one
      // version whose file it writes: S5a·14 releasing 2027-01 never rewrites 2026-12.json.
      if (process.env.UPDATE_API === v) {
        const was = existsSync(fileOf(v)) ? read(v) : {}
        expect(lostFrom(was, current), 'UPDATE_API refuses to write a snapshot that narrows the released one').toEqual([])
        writeFileSync(fileOf(v), JSON.stringify(current, null, 1) + '\n')
      }
      expect(existsSync(fileOf(v)), `released/${v}.json is missing: a released version always has its snapshot (UPDATE_API=${v} writes it, on purpose)`).toBe(true)
      expect(lostFrom(read(v), current)).toEqual([])
    })
    else it('is not released: no snapshot yet, and none written before its release date', () => {
      expect(process.env.UPDATE_API === v, `give ${v} its date in VERSION_RELEASED before writing its snapshot`).toBe(false)
      expect(existsSync(fileOf(v)), `released/${v}.json exists but ${v} has no release date`).toBe(false)
    })
    if (before) it(`answers everything ${before} answers`, () => {
      const current = shapes(v)
      expect(lostFrom(shapes(before), current)).toEqual([])
      if (VERSION_RELEASED[before]) expect(lostFrom(read(before), current)).toEqual([])
    })
    it('the published description names no merchant cost', () => {
      const doc = JSON.stringify(VERSIONS[v].openApi())
      for (const k of SENTINELS) expect(doc).not.toContain(k)
    })
  })
}

describe('released versions', () => {
  it('UPDATE_API names a version this build serves', () => {
    const u = process.env.UPDATE_API
    if (u) expect(API_VERSIONS as readonly string[], `UPDATE_API=${u}: name the version, e.g. UPDATE_API=2026-12`).toContain(u)
  })
  it('the checker catches a removal, a narrowing and a field turning optional', () => {
    const a = z.toJSONSchema(z.strictObject({ x: z.string(), k: z.enum(['a', 'b']), n: z.number() })) as J
    expect(narrowed(a, z.toJSONSchema(z.strictObject({ x: z.string(), k: z.enum(['a', 'b']) })) as J)).toEqual(['$.n: removed'])
    expect(narrowed(a, z.toJSONSchema(z.strictObject({ x: z.string(), k: z.enum(['a']), n: z.number() })) as J)).toEqual(['$.k: enum lost b'])
    expect(narrowed(a, z.toJSONSchema(z.strictObject({ x: z.string().optional(), k: z.enum(['a', 'b']), n: z.number() })) as J)).toEqual(['$.x: no longer always answered'])
    expect(narrowed(a, z.toJSONSchema(z.strictObject({ x: z.string(), k: z.enum(['a', 'b', 'c']), n: z.number(), more: z.string().optional() })) as J)).toEqual([])
  })
  it('a successor whose Shop drops a field of its predecessor’s fails (S5a·5)', () => {
    const planted = { ...shapes('2026-12'), Shop: z.toJSONSchema(S2612.Shop.omit({ tagline: true }), { io: 'output' }) as J }
    expect(lostFrom(shapes('2026-12'), planted)).toEqual(['Shop.tagline: removed'])
  })
  it('every version this build serves has its release entry and its schemas here', () => {
    expect(Object.keys(VERSION_RELEASED).sort()).toEqual([...API_VERSIONS].sort())
    expect(Object.keys(VERSIONS).sort()).toEqual([...API_VERSIONS].sort())
  })
})
