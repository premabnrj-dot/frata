import 'server-only'
import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { tarOf, type ArchiveFile } from '@/domains/studio/archive'

// =============================================================================
// FILE: src/lib/studio/starter.ts — STARTER 0'S ARCHIVE (plan docs/plans/2026-11-22-v3a-runtime.md § The first test,
// step 3). `kit/starter` read from the deployment (next.config's outputFileTracingIncludes ships it with the Studio
// routes), packed by src/domains/studio/archive.ts once per process, with its sha256. Never node_modules, a build or an
// env file. A store whose site repository is registered gets the repository mounted instead (V2a 1·6, ./mount.ts); the
// file stays for a store without one. Its files' git blob SHAs (`starterBlobs`) are what a mounted repository's
// instruction files and a push's build config are compared with (src/domains/sites/instructions.ts, policy.ts).
// =============================================================================

const ROOT = join(process.cwd(), 'kit', 'starter')
// `package-lock.json`: npm is closed in the sandbox, so the lock is a third of the tar for nothing (unit economics review
// of the phase, F4).
const SKIP = new Set(['node_modules', '.next', '.vercel', '.git', '.turbo', 'dist', 'out', '.DS_Store', 'package-lock.json'])
/** Never an env file of any name (`.env.example`, the kit's own list of names, is the one kept). */
const skipped = (n: string) => SKIP.has(n) || (n.startsWith('.env') && n !== '.env.example')

let made: { bytes: Uint8Array; sha256: string } | null = null
let kit: ArchiveFile[] | null = null

/** Every file of the kit as the deployment holds it (the lock file too; never node_modules, a build or an env file). */
function kitFiles(): ArchiveFile[] {
  if (kit) return kit
  const files: ArchiveFile[] = []
  const walk = (dir: string) => {
    for (const n of readdirSync(dir).sort()) {
      if (n !== 'package-lock.json' && skipped(n)) continue
      const p = join(dir, n)
      const st = lstatSync(p)
      if (st.isSymbolicLink()) continue // never follows a link out of the kit (security review of R6, LOW-2)
      if (st.isDirectory()) walk(p)
      else if (st.isFile()) files.push({ path: relative(ROOT, p).split('\\').join('/'), bytes: new Uint8Array(readFileSync(p)) })
    }
  }
  walk(ROOT)
  if (!files.length) throw new Error('starter: kit/starter is not in the deployment')
  kit = files
  return kit
}

export function starterArchive(): { bytes: Uint8Array; sha256: string } {
  if (made) return made
  const bytes = tarOf(kitFiles().filter((f) => !f.path.split('/').some(skipped)))
  made = { bytes, sha256: createHash('sha256').update(bytes).digest('hex') }
  return made
}

/** Git's own SHA of a file's bytes (a blob object: `blob <length>\0<bytes>`, SHA-1), as GitHub names it. */
export const gitBlobSha = (bytes: Uint8Array): string => createHash('sha1').update(`blob ${bytes.byteLength}\0`).update(bytes).digest('hex')

let blobs: ReadonlyMap<string, string> | null = null
/** The starter's files by path, each as its git blob SHA: what a site repository is seeded from (1·3, Q7), so 1·6's
 *  instruction check and 1·7's build-config check compare a repository's files with these. */
export function starterBlobs(): ReadonlyMap<string, string> {
  blobs ??= new Map(kitFiles().map((f) => [f.path, gitBlobSha(f.bytes)]))
  return blobs
}
