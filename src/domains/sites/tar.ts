// =============================================================================
// FILE: src/domains/sites/tar.ts — READING THE AGENT'S ARCHIVE OF THE SITE (V2a 1·7; plan
// docs/plans/2026-11-24-v2a-builds-and-previews.md § The 1·7 design fix; security review of V2a·1–2, constraints for 1·7).
// The agent writes its worktree as a tar to /mnt/session/outputs/ (ARCHIVE_NAME); the `site.build` sender downloads it,
// un-gzips it under a cap (src/lib/sites/build-sender.ts) and reads it here. Only regular files are kept: a symlink, a
// hard link, a device or any entry type this reader does not know refuses the whole archive (never skipped: a skipped
// link could hide a file the policy should have seen). Directories are implied by paths. Every count and size is capped
// before a byte is copied. Paths come back as the archive wrote them; the path policy (./policy.ts) judges them. Pure.
// =============================================================================

/** The one file name the sender reads from the session's outputs (the agent is told it in studio/agents/frrata-agent). */
export const ARCHIVE_NAME = 'site.tar.gz'

export const ARCHIVE_CAPS = {
  /** The gzip file as downloaded. */
  compressed: 8 * 1024 * 1024,
  /** The tar once un-gzipped (the starter is ~0.3 MB without its lock file). */
  unpacked: 48 * 1024 * 1024,
  /** Entries of any kind, headers included. */
  entries: 4000,
  /** One file (the GitHub client's own blob cap). */
  file: 4 * 1024 * 1024,
} as const

export type ArchiveCode = 'archive_bad' | 'archive_entry' | 'archive_too_large' | 'archive_too_many'
export type TarFile = { path: string; bytes: Uint8Array }
export type TarResult = { ok: true; files: TarFile[] } | { ok: false; code: ArchiveCode }

const dec = new TextDecoder('utf-8', { fatal: true })
const BLOCK = 512

function str(b: Uint8Array, off: number, len: number): string | null {
  const s = b.subarray(off, off + len)
  const end = s.indexOf(0)
  try { return dec.decode(end === -1 ? s : s.subarray(0, end)) } catch { return null }
}
/** An octal field (GNU's base-256 form is refused: no file here is that large). */
function oct(b: Uint8Array, off: number, len: number): number | null {
  if (b[off]! & 0x80) return null
  const t = (str(b, off, len) ?? '').replace(/[\s\0]+$/, '').trim()
  if (!/^[0-7]{1,12}$/.test(t)) return t === '' ? 0 : null
  return parseInt(t, 8)
}
function checksumOk(h: Uint8Array): boolean {
  const want = oct(h, 148, 8)
  if (want === null) return false
  let sum = 0
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : h[i]!
  return sum === want
}
/** A pax record set's `path`, if any (other keys are ignored). */
function paxPath(data: Uint8Array): string | null | undefined {
  let s: string
  try { s = dec.decode(data) } catch { return null }
  let path: string | undefined
  for (let i = 0; i < s.length;) {
    const sp = s.indexOf(' ', i)
    const len = sp === -1 ? NaN : Number(s.slice(i, sp))
    if (!Number.isSafeInteger(len) || len <= 0 || i + len > s.length) return null
    const rec = s.slice(sp + 1, i + len - 1)
    const eq = rec.indexOf('=')
    if (eq === -1) return null
    if (rec.slice(0, eq) === 'path') path = rec.slice(eq + 1)
    i += len
  }
  return path
}

/** The regular files of a tar, or why it is refused. */
export function readTar(tar: Uint8Array, caps: { entries: number; unpacked: number; file: number } = ARCHIVE_CAPS): TarResult {
  if (tar.byteLength > caps.unpacked) return { ok: false, code: 'archive_too_large' }
  const files: TarFile[] = []
  let off = 0, entries = 0, nextPath: string | null = null
  while (true) {
    if (off + BLOCK > tar.byteLength) return { ok: false, code: 'archive_bad' } // no end marker
    const h = tar.subarray(off, off + BLOCK)
    if (h.every((x) => x === 0)) break // the end (two zero blocks; one is enough to stop)
    if (++entries > caps.entries) return { ok: false, code: 'archive_too_many' }
    if (!checksumOk(h)) return { ok: false, code: 'archive_bad' }
    const size = oct(h, 124, 12)
    if (size === null) return { ok: false, code: 'archive_bad' }
    const type = String.fromCharCode(h[156]!)
    const dataStart = off + BLOCK
    const dataEnd = dataStart + size
    if (dataEnd > tar.byteLength) return { ok: false, code: 'archive_bad' }
    off = dataStart + Math.ceil(size / BLOCK) * BLOCK
    const data = tar.subarray(dataStart, dataEnd)
    if (type === 'x' || type === 'L') {
      // The next entry's long name: a pax `path` record, or GNU's long-name entry.
      if (size > 64 * 1024) return { ok: false, code: 'archive_bad' }
      const p = type === 'x' ? paxPath(data) : str(data, 0, data.length)
      if (p === null) return { ok: false, code: 'archive_bad' }
      if (p !== undefined) nextPath = p
      continue
    }
    if (type === 'g') continue // pax global header: nothing this reader uses
    const name = nextPath ?? (() => {
      const n = str(h, 0, 100)
      const magic = str(h, 257, 6)
      const prefix = magic?.startsWith('ustar') ? str(h, 345, 155) : ''
      return n === null || prefix === null ? null : prefix ? `${prefix}/${n}` : n
    })()
    nextPath = null
    if (name === null) return { ok: false, code: 'archive_bad' }
    if (type === '5') continue // a directory: implied by the files' paths
    if (type !== '0' && type !== '\0' && type !== '7') return { ok: false, code: 'archive_entry' } // links, devices, fifos, unknown
    if (size > caps.file) return { ok: false, code: 'archive_too_large' }
    files.push({ path: name, bytes: data.slice() })
  }
  return { ok: true, files }
}
