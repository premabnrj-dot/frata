// check:tenant's admin-import fence (ADR-0007), as pure functions: scripts/check-tenant.mjs reports them,
// scripts/__tests__/check-tenant-admin-fence.test.ts imports them. Both patterns match a dynamic import() as well as a
// from-clause, as DATA_MODULE does (tenancy review of S7a·17): `import('@/lib/admin/theme-today')` is an import.

export const ADMIN_DB = /(?:from\s+|import\(\s*)['"]@\/lib\/db\/admin['"]/
export const ADMIN_LIB = /(?:from\s+|import\(\s*)['"]@\/lib\/admin(\/[^'"]*)?['"]/

/**
 * `text` is the file's code with relative imports written as @/ paths (check-tenant's source()). `inApp` lists the
 * app files outside Admin that may import src/lib/admin, with why.
 */
export function adminFenceFailures(file, text, inApp = {}) {
  const out = []
  if (ADMIN_DB.test(text) && !file.startsWith('src/lib/admin/') && file !== 'src/lib/db/admin.ts') {
    out.push(`${file}  imports the admin connection — only src/lib/admin/** may (ADR-0007)`)
  }
  if (ADMIN_LIB.test(text) && !file.startsWith('src/app/(admin)/') && !file.startsWith('src/lib/admin/') && !inApp[file]) {
    out.push(`${file}  imports src/lib/admin — only Admin pages and actions may (ADR-0007)`)
  }
  return out
}
