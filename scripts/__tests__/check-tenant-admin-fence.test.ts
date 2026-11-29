import { describe, expect, it } from 'vitest'

// check:tenant's admin-import fence (ADR-0007; S7a·17, tenancy review of S7a): a dynamic import() is an import.
describe('check:tenant, the admin-import fence', async () => {
  const { adminFenceFailures } = await import('../lib/admin-fence.mjs')
  const TODAY = '@/lib/admin/theme-today'

  it('a from-clause import of src/lib/admin from the console fails', () => {
    expect(adminFenceFailures('src/app/(console)/console/page.tsx', `import { themeNewItems } from '${TODAY}'`)).not.toEqual([])
  })
  it('a dynamic import of the seam file from the console fails', () => {
    const text = `const m = await import('${TODAY}')`
    expect(adminFenceFailures('src/app/(console)/console/page.tsx', text).join('\n')).toMatch(/imports src\/lib\/admin/)
    expect(adminFenceFailures('src/app/(console)/console/page.tsx', `await import( "${TODAY}" )`)).not.toEqual([])
  })
  it('a dynamic import of the admin connection outside src/lib/admin fails', () => {
    expect(adminFenceFailures('src/lib/queries/x.ts', `const { adminDb } = await import('@/lib/db/admin')`).join('\n')).toMatch(/admin connection/)
    expect(adminFenceFailures('src/lib/queries/x.ts', `import { adminDb } from '@/lib/db/admin'`)).not.toEqual([])
  })
  it('Admin pages, src/lib/admin, the connection itself and a listed app file pass', () => {
    const text = `import { x } from '${TODAY}'\nconst y = await import('${TODAY}')`
    expect(adminFenceFailures('src/app/(admin)/admin/page.tsx', text)).toEqual([])
    expect(adminFenceFailures('src/lib/admin/today.ts', text + `\nimport { adminDb } from '@/lib/db/admin'`)).toEqual([])
    expect(adminFenceFailures('src/lib/db/admin.ts', `import('@/lib/db/admin')`)).toEqual([])
    expect(adminFenceFailures('src/app/api/cron/drain/route.ts', text, { 'src/app/api/cron/drain/route.ts': 'why' })).toEqual([])
  })
})
