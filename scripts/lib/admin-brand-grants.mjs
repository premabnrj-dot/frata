// The checkout design and the waiting brand changes reach no Admin read (one-address P2, drizzle/0161; S5a·2b, tenancy
// audit of S5a·1 LOW 1): no grant on checkout_design or brand_proposals names frata_admin, alone or in a role list.
// check:tenant runs it on every migration (comment lines already stripped, lower case); proof § 113 asserts
// insufficient_privilege on a real Postgres. Pure, so scripts/__tests__/admin-brand-grants.test.ts plants grants in it.
const GRANT = /grant\s+(?:select|insert|update|delete|all|references|trigger|truncate)[^;]*?\bon\s+(?:table\s+)?[^;]*?\b(checkout_design|brand_proposals)\b[^;]*?\bto\b[^;]*\bfrata_admin\b/g

/** One problem per grant on either table that reaches frata_admin. */
export function adminBrandGrantProblems(sql) {
  return [...sql.matchAll(GRANT)].map((m) => `grant on ${m[1]} to frata_admin  — Admin reads no checkout design and no waiting brand change (one-address P2)`)
}
