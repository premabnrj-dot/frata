// Speed plan 1·9 (2026-11-29): the app's pool connects with `fetch_types: false` and registers the built-in array types
// itself (src/lib/db/pg-arrays.ts). Here, on a real Postgres, every array column of the schema and an array of every
// built-in type read the same through that pool as through postgres.js's default (which asks the server on each
// connect), with drizzle on both as the app has it; a JS array sent as a parameter arrives the same; and the app's pool
// never sends the pg_type query. Skipped unless INT_DB_HOST is set.
import { describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'

// A value with quotes, a comma, a backslash, an empty string, a NULL and the word NULL, per element type the schema uses.
const SAMPLE: Record<string, string> = {
  text: `{"a,b","say \\"hi\\"","back\\\\slash","",NULL,"NULL","कला"}`,
  int4: '{1,-2,NULL,2147483647}',
  int8: '{9007199254740993,-1,NULL}',
  uuid: '{d7342b03-4f9e-45db-b5e0-3760967cb3c7,NULL}',
}

describe.skipIf(!host)('array types without fetch_types', () => {
  it('reads and sends arrays exactly as postgres.js does after its fetch', async () => {
    const postgres = (await import('postgres')).default
    const { drizzle } = await import('drizzle-orm/postgres-js')
    const { APP_POOL, POOL } = await import('../index')
    const { withArrayTypes, BUILTIN_ARRAYS } = await import('../pg-arrays')
    const url = `postgresql://postgres@${host}/${dbName}`
    const asked: string[] = []
    const fetched = postgres(url, { ...POOL, max: 1, onnotice: () => {} })
    const mine = withArrayTypes(postgres(url, { ...APP_POOL, max: 1, onnotice: () => {}, debug: (_c, q) => { asked.push(q) } }))
    const [a, b] = [drizzle(fetched), drizzle(mine)]
    // The outcome, a failure included (postgres.js's parser reads an unquoted NULL inside a json array as the text NULL).
    const settle = (p: PromiseLike<unknown>) => Promise.resolve(p).then((value) => ({ value }), (e: Error) => ({ error: String(e.cause ?? e.message) }))
    try {
      expect(APP_POOL.fetch_types).toBe(false)
      // Every array column in the schema, by its declared type (and its rows, where the table has any).
      const cols = await a.execute<{ tbl: string; col: string; type: string; elem: string }>(sql`
        select c.relname tbl, a.attname col, format_type(a.atttypid, a.atttypmod) type, et.typname elem
          from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
          join pg_type t on t.oid = a.atttypid join pg_type et on et.oid = t.typelem
         where n.nspname = 'public' and c.relkind in ('r', 'p') and t.typcategory = 'A' and a.attnum > 0 and not a.attisdropped order by 1, 2`)
      expect(cols.length).toBeGreaterThan(20)
      for (const c of cols) {
        // A new element type needs a sample here first.
        expect(SAMPLE[c.elem], `${c.tbl}.${c.col} (${c.type}): add a sample`).toBeDefined()
        const q = sql`select ${SAMPLE[c.elem]}::${sql.raw(c.type)} as v, (select ${sql.identifier(c.col)} from ${sql.identifier(c.tbl)} where ${sql.identifier(c.col)} is not null limit 1) as r`
        expect(await settle(b.execute(q)), `${c.tbl}.${c.col}`).toEqual(await settle(a.execute(q)))
      }
      // An array of every built-in type, as a raw query builds one (array_agg, functions returning text[]).
      const types = await a.execute<{ oid: number; arr: number; name: string }>(sql`select t.oid::int, t.typarray::int arr, format_type(t.oid, null) as name from pg_type t where t.oid = any(${`{${BUILTIN_ARRAYS.map(([o]) => o).join(',')}}`}::oid[]) order by 1`)
      expect(types.map((t) => [t.oid, t.arr])).toEqual([...BUILTIN_ARRAYS].sort((x, y) => x[0] - y[0]).map((p) => [...p]))
      const LIT: Record<string, string> = { boolean: `array[true,false,null]`, smallint: `array[1,null]::int2[]`, integer: `array[1,2]`, bigint: `array[1::int8,null]`,
        real: `array[1.5::real]`, 'double precision': `array[2.25::float8]`, numeric: `array[1.10::numeric, null]`, text: `array['a,"b',null]`, 'character varying': `array['x'::varchar]`,
        uuid: `array['d7342b03-4f9e-45db-b5e0-3760967cb3c7'::uuid]`, json: `array['{"a":[1,"}"]}'::json]`, jsonb: `array['{"a":1}'::jsonb, null]`, date: `array['2026-11-29'::date]`,
        'timestamp without time zone': `array['2026-11-29 10:00'::timestamp]`, 'timestamp with time zone': `array['2026-11-29 10:00+05:30'::timestamptz]`,
        'time without time zone': `array['10:00'::time]`, interval: `array['1 day'::interval]`, bytea: `array['\\x0102'::bytea]`, oid: `array[1::oid]` }
      for (const t of types) {
        const lit = LIT[t.name] ?? `array[null]::${t.name}[]`
        const q = sql.raw(`select ${lit} as v`)
        expect(await settle(b.execute(q)), t.name).toEqual(await settle(a.execute(q)))
      }
      // Sent: a JS array as one parameter (postgres.js serialises it by the array type).
      for (const [v, ty] of [[['a', 'b"c', 'd,e', null], 'text[]'], [[1, 2, null], 'int4[]'], [[true, false], 'bool[]']] as const) {
        const raw = (s: typeof fetched) => s.unsafe(`select $1::${ty} as v`, [v as never])
        expect(await settle(raw(mine)), ty).toEqual(await settle(raw(fetched)))
      }
      expect(asked.some((q) => /pg_catalog\.pg_type/.test(q))).toBe(false)
      // Not vacuous: without the registration a raw text[] comes back as its text.
      const bare = postgres(url, { ...APP_POOL, max: 1, onnotice: () => {} })
      try {
        expect((await bare.unsafe(`select '{a,b}'::text[] as v`))[0]?.v).toBe('{a,b}')
        expect((await mine.unsafe(`select '{a,b}'::text[] as v`))[0]?.v).toEqual(['a', 'b'])
      } finally { await bare.end({ timeout: 1 }) }
    } finally { await fetched.end({ timeout: 1 }); await mine.end({ timeout: 1 }) }
  }, 60_000)
})
