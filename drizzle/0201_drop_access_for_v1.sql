-- apply: after-live
-- The sign-in checked on our side (speed plan 1·3), CONTRACT: app_access_for (0151) is dropped; every build since 0196
-- calls app_access_for_v2 (src/lib/db/platform.ts, `check:layers` refuses the old name in src/). Apply ONLY after that
-- build is live and the old deployment's functions have run out (docs/setup.md § The sign-in checked on our side). A
-- rollback to an older build after this needs 0151's function re-created WITH 0129's revoke/grant (drizzle/0129:735-753:
-- revoked from public, anon, authenticated, service_role; executed by frata_app only). Proof: tenancy.sql § 113b.
drop function app_access_for(uuid, uuid, text, text);
