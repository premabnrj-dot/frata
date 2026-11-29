import type postgres from 'postgres'

// =============================================================================
// FILE: src/lib/db/pg-arrays.ts — ARRAY TYPES WITHOUT ASKING THE SERVER (speed plan 1·9, 2026-11-29).
//
// postgres.js asks the server for every array type on each new connection (`fetch_types`: one more round trip before
// the connection's first query, every connect: idle_timeout drops idle connections after 20 s). Postgres's built-in
// types have fixed OIDs (pg_type.dat; the same on every server and version), so the app's pool passes
// `fetch_types: false` and registers them here, exactly as postgres.js's own addArrayType does after its fetch
// (node_modules/postgres/src/connection.js): the array OID's parser, its serializer and typeArrayMap. The parser and
// serializer below are postgres.js's (types.js, Unlicense), unchanged.
//
// Only built-in element types: the schema has no enum, domain or composite array column, and an array of one would come
// back as its text. Proof: src/lib/db/__tests__/pg-arrays.int.test.ts reads every array column of the schema, and the
// array a raw query builds of each built-in type, through both pools and expects the same values.
// =============================================================================

/** [element OID, array OID] for every built-in base type (pg_type where typcategory = 'A'; PostgreSQL 16). */
export const BUILTIN_ARRAYS: readonly (readonly [number, number])[] = [
  [16, 1000], [17, 1001], [18, 1002], [19, 1003], [20, 1016], [21, 1005], [22, 1006], [23, 1007], [24, 1008], [25, 1009],
  [26, 1028], [27, 1010], [28, 1011], [29, 1012], [30, 1013], [114, 199], [142, 143], [600, 1017], [601, 1018],
  [602, 1019], [603, 1020], [604, 1027], [628, 629], [650, 651], [700, 1021], [701, 1022], [718, 719], [774, 775],
  [790, 791], [829, 1040], [869, 1041], [1033, 1034], [1042, 1014], [1043, 1015], [1082, 1182], [1083, 1183],
  [1114, 1115], [1184, 1185], [1186, 1187], [1266, 1270], [1560, 1561], [1562, 1563], [1700, 1231], [1790, 2201],
  [2202, 2207], [2203, 2208], [2204, 2209], [2205, 2210], [2206, 2211], [2950, 2951], [2970, 2949], [3220, 3221],
  [3614, 3643], [3615, 3645], [3642, 3644], [3734, 3735], [3769, 3770], [3802, 3807], [4072, 4073], [4089, 4090],
  [4096, 4097], [4191, 4192], [5038, 5039], [5069, 271],
]

type Sql = ReturnType<typeof postgres>
type Parser = ((x: string) => unknown) & { array?: boolean }
type Opts = { parsers: Record<number, Parser | undefined>; serializers: Record<number, ((x: unknown) => unknown) | undefined>; shared: { typeArrayMap: Record<number, number> }; transform: { undefined?: unknown } }

/** Registers the built-in array types on a pool made with `fetch_types: false`, as postgres.js's fetch would. Call it
 *  before drizzle() wraps the pool (drizzle then sets its own date and numeric handlers, as it does after a fetch). */
export function withArrayTypes<T extends Sql>(sql: T): T {
  const options = (sql as unknown as { options: Opts }).options
  for (const [oid, typarray] of BUILTIN_ARRAYS) {
    if (options.parsers[typarray] && options.serializers[typarray]) continue
    const parser = options.parsers[oid]
    options.shared.typeArrayMap[oid] = typarray
    const parse: Parser = (xs: string) => arrayParser(xs, parser, typarray)
    parse.array = true
    options.parsers[typarray] = parse
    options.serializers[typarray] = (xs: unknown) => arraySerializer(xs, options.serializers[oid], options, typarray)
  }
  return sql
}

// ── postgres.js src/types.js (Unlicense), unchanged but for types ──

function arrayEscape(x: string) {
  return x.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

function arraySerializer(xs: unknown, serializer: ((x: unknown) => unknown) | undefined, options: Opts, typarray: number): unknown {
  if (Array.isArray(xs) === false) return xs
  const list = xs as unknown[]
  if (!list.length) return '{}'
  const first = list[0] as { type?: unknown }
  // Only _box (1020) has the ';' delimiter for arrays, all other types use the ',' delimiter
  const delimiter = typarray === 1020 ? ';' : ','
  if (Array.isArray(first) && !first.type) return '{' + list.map((x) => arraySerializer(x, serializer, options, typarray)).join(delimiter) + '}'
  return '{' + list.map((x) => {
    if (x === undefined) {
      x = options.transform.undefined
      if (x === undefined) throw new Error('UNDEFINED_VALUE: Undefined values are not allowed')
    }
    const v = x as { type?: unknown; value?: unknown }
    return x === null ? 'null' : '"' + arrayEscape(serializer ? String(serializer(v.type ? v.value : x)) : '' + x) + '"'
  }).join(delimiter) + '}'
}

type State = { i: number; char: string | null; str: string; quoted: boolean; last: number; p?: string | null }

function arrayParser(x: string, parser: Parser | undefined, typarray: number) {
  const s: State = { i: 0, char: null, str: '', quoted: false, last: 0 }
  return arrayParserLoop(s, x, parser, typarray)
}

function arrayParserLoop(s: State, x: string, parser: Parser | undefined, typarray: number): unknown[] {
  const xs: unknown[] = []
  const delimiter = typarray === 1020 ? ';' : ','
  for (; s.i < x.length; s.i++) {
    s.char = x[s.i]!
    if (s.quoted) {
      if (s.char === '\\') {
        s.str += x[++s.i]
      } else if (s.char === '"') {
        xs.push(parser ? parser(s.str) : s.str)
        s.str = ''
        s.quoted = x[s.i + 1] === '"'
        s.last = s.i + 2
      } else {
        s.str += s.char
      }
    } else if (s.char === '"') {
      s.quoted = true
    } else if (s.char === '{') {
      s.last = ++s.i
      xs.push(arrayParserLoop(s, x, parser, typarray))
    } else if (s.char === '}') {
      s.quoted = false
      if (s.last < s.i) xs.push(parser ? parser(x.slice(s.last, s.i)) : x.slice(s.last, s.i))
      s.last = s.i + 1
      break
    } else if (s.char === delimiter && s.p !== '}' && s.p !== '"') {
      xs.push(parser ? parser(x.slice(s.last, s.i)) : x.slice(s.last, s.i))
      s.last = s.i + 1
    }
    s.p = s.char
  }
  if (s.last < s.i) xs.push(parser ? parser(x.slice(s.last, s.i + 1)) : x.slice(s.last, s.i + 1))
  return xs
}
