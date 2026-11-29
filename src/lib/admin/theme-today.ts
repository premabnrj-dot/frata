import 'server-only'
import { adminDb } from '@/lib/db/admin'
import { themeVersions } from '@/lib/db/schema-themes'
import type { StaffOk } from '@/lib/auth/require-staff'
import type { TodayItem } from '@/domains/admin/today'
import { codeSource } from '@/domains/themes/source'

// Admin Today's theme source (S7a·17): the one file of Admin's Today that reads theme code. It is in the gate's SEAM list
// (scripts/check-themes-imports.mjs), so it may import theme code; S7b rewrites this body and nothing else. It reads
// through adminDb(), so it lives under src/lib/admin (check:tenant), and only Admin imports it. Called only from
// READERS.theme_new in today.ts, after the TODAY_SOURCES role filter. `theme_versions` is platform data, so taking the
// staff member is for clarity (src/lib/admin functions take StaffOk), not for a leak.

// A version in this build with no row yet is new in this deploy (versionState 'deployed'): the small table only,
// never every shop's publishes (speed review on the plan, HIGH 2).
export async function themeNewItems(_staff: StaffOk): Promise<TodayItem[]> {
  const rows = await adminDb().select({ key: themeVersions.themeKey, version: themeVersions.version }).from(themeVersions)
  const known = new Set(rows.map((r) => `${r.key}@${r.version}`))
  return codeSource.keys().flatMap((k) => codeSource.versions(k)).filter((m) => !known.has(`${m.key}@${m.version}`)).map((v) => ({
    kind: 'theme_new' as const, key: `${v.key}@${v.version}`, title: `${v.name} ${v.version} is new in this deploy`, line: 'Add pilot stores, then release it',
    action: `Open ${v.name} ${v.version}`, href: `/admin/themes/${v.key}/${v.version}`, since: null,
  }))
}
