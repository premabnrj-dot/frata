-- =============================================================================
-- C1b·3b (plan docs/plans/2026-11-23-c1-category-packs.md; security review 2026-11-29 MED-1, tenancy review MED): Ask the
-- owner on Settings › Store details. What a store sells writes its returns page's condition lines, so after handover it
-- is the owner's (OWNER_ONLY_FIELDS.store), and its partner may ask. app_ask_owner (0150) is made again with 'store' in its
-- page list and nothing else changed: the store from app_current_tenant(), a live partner of this store, a store with an
-- owner, one line a page an India day under the advisory lock. Its grants are restated as 0150's. Applied before the push
-- that adds 'store' to ASK_PAGES (until then no caller sends it).
-- =============================================================================
create or replace function app_ask_owner(p_uid uuid, p_page text) returns boolean
  language plpgsql volatile security definer set search_path = '' as $$
declare t uuid := public.app_current_tenant();
begin
  if t is null or p_uid is null then return false; end if;
  if p_page is null or p_page not in ('policies', 'business', 'contact', 'invoices', 'store') then return false; end if;
  -- A live partner of THIS store: its members row (role partner, never a Builder), its person live in a live, approved
  -- partner, and the store's link to that partner not removed.
  if not exists (select 1 from public.members m
                   join public.app_pm_live(p_uid) me on me.member_id = m.partner_member_id
                   join public.partner_links l on l.tenant_id = m.tenant_id and l.partner_id = me.partner_id and l.removed_at is null
                  where m.tenant_id = t and m.user_id = p_uid and m.role = 'partner') then return false; end if;
  -- Before handover nothing is locked, so there is no one to ask.
  if not exists (select 1 from public.members m where m.tenant_id = t and m.role = 'owner') then return false; end if;
  -- One line a page an India day, whoever asks: two asks at once wait here, and the second sees the first's line.
  perform pg_advisory_xact_lock(hashtext('ask_owner:' || t::text || ':' || p_page));
  if exists (select 1 from public.notices n where n.tenant_id = t and n.source_kind = 'ask_owner' and n.href = '/console/settings/' || p_page
              and n.created_at >= (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')) then return false; end if;
  perform public.notice_write(t, 'needs_you', 'ask_owner', null, null, null, '/console/settings/' || p_page, false, true, null, p_uid);
  return true;
end $$;
--> statement-breakpoint
revoke all on function app_ask_owner(uuid, text) from public, anon, authenticated, service_role, frata_admin, frata_builder;
--> statement-breakpoint
grant execute on function app_ask_owner(uuid, text) to frata_app;
