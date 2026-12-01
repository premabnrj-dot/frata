import { describe, expect, it } from 'vitest'
import { tarOf } from '@/domains/studio/archive'
import { readTar } from '../tar'

// V2a 1·7: the agent's archive, regular files only, every size capped (security review of V2a·1–2, constraints for 1·7).
const enc = new TextEncoder()
const dec = new TextDecoder()

/** One raw ustar header block (for entries tarOf never writes: links, pax records). */
function header(name: string, size: number, type: string, link = ''): Uint8Array {
  const h = new Uint8Array(512)
  const put = (off: number, v: string) => h.set(enc.encode(v), off)
  const oct = (n: number, len: number) => n.toString(8).padStart(len - 1, '0') + '\0'
  put(0, name); put(100, oct(0o644, 8)); put(108, oct(0, 8)); put(116, oct(0, 8)); put(124, oct(size, 12)); put(136, oct(0, 12))
  put(148, '        '); put(156, type); put(157, link); put(257, 'ustar\u000000')
  let sum = 0; for (const b of h) sum += b
  put(148, sum.toString(8).padStart(6, '0') + '\0 ')
  return h
}
const pad = (b: Uint8Array) => { const out = new Uint8Array(Math.ceil(b.length / 512) * 512); out.set(b); return out }
const join = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length } return out }
const END = new Uint8Array(1024)

describe('readTar', () => {
  it('reads the regular files of a plain archive', () => {
    const r = readTar(tarOf([{ path: 'app/page.tsx', bytes: enc.encode('export default 1\n') }, { path: 'README.md', bytes: enc.encode('# x\n') }]))
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.files.map((f) => [f.path, dec.decode(f.bytes)])).toEqual([['README.md', '# x\n'], ['app/page.tsx', 'export default 1\n']]) // tarOf writes them sorted
  })
  it('skips directories and reads a pax path and a GNU long name', () => {
    const long = 'app/' + 'x'.repeat(120) + '.tsx'
    const rec = (k: string, v: string) => { let s = ` ${k}=${v}\n`; let n = s.length; n += String(n + String(n).length).length; return `${n}${s}` }
    const pax = enc.encode(rec('path', long))
    const body = enc.encode('1')
    const t = join(header('app/', 0, '5'), header('PaxHeader', pax.length, 'x'), pad(pax), header('short', 1, '0'), pad(body),
      header('././@LongLink', long.length + 1, 'L'), pad(enc.encode(long + '\0')), header('cut', 1, '0'), pad(body), END)
    const r = readTar(t)
    expect(r.ok && r.files.map((f) => f.path)).toEqual([long, long])
  })
  it('refuses a symlink, a hard link, a device or an unknown entry: the whole archive', () => {
    for (const type of ['2', '1', '3', '4', '6', 'K', 'S']) {
      expect(readTar(join(header('app/a.tsx', 0, type, '/etc/passwd'), END)), type).toEqual({ ok: false, code: 'archive_entry' })
    }
  })
  it('refuses a bad checksum, a truncated body, a missing end, and counts and sizes over the caps', () => {
    const good = tarOf([{ path: 'a.ts', bytes: enc.encode('x') }])
    const bad = good.slice(); bad[0] = 'b'.charCodeAt(0)
    expect(readTar(bad)).toEqual({ ok: false, code: 'archive_bad' })
    expect(readTar(join(header('a.ts', 4096, '0'), new Uint8Array(512)))).toEqual({ ok: false, code: 'archive_bad' })
    expect(readTar(join(header('a.ts', 1, '0'), pad(enc.encode('x'))))).toEqual({ ok: false, code: 'archive_bad' })
    const many = tarOf(Array.from({ length: 5 }, (_, i) => ({ path: `f${i}.ts`, bytes: enc.encode('x') })))
    expect(readTar(many, { entries: 4, unpacked: 1e6, file: 1e6 })).toEqual({ ok: false, code: 'archive_too_many' })
    expect(readTar(good, { entries: 10, unpacked: 1e6, file: 0 })).toEqual({ ok: false, code: 'archive_too_large' })
    expect(readTar(good, { entries: 10, unpacked: 100, file: 1e6 })).toEqual({ ok: false, code: 'archive_too_large' })
  })
})
