-- ═══ V3b K7 (docs/plans/2026-11-24-v3b-first.md § K7; owner 2026-11-29 "builders yes"): a partner's Builder in Studio ══
-- A Builder (ADR-0015) reads only as frata_builder and never sees orders, shoppers or costs. In Studio they read their own
-- chat, cards and turns, under the same tenant-and-partner policies, and write only through definers. Admitted only while
-- the database's partners switch is on (a Builder is never Frrata staff), assigned to the store, with a live partner
-- step-up. Their cards are read-only (no shop.build): Apply and Not this stay the app login's, never granted here.

-- ── The person (as 0167), a Builder too: a `members` row of role builder for their membership, assigned to the store,
--    and only while the partners switch is on. ──
create or replace function app_studio_person(p_uid uuid, p_tenant uuid) returns table (member_id uuid, partner_id uuid)
  language sql stable security definer set search_path = '' as $$
  select me.member_id, me.partner_id from public.app_pm_live(p_uid) me
   where me.role in ('owner', 'lead', 'builder')
     and exists (select 1 from public.members m where m.tenant_id = p_tenant and m.user_id = p_uid and m.partner_member_id = me.member_id
                   and m.role = case when me.role = 'builder' then 'builder' else 'partner' end)
     and exists (select 1 from public.partner_links l where l.tenant_id = p_tenant and l.partner_id = me.partner_id and l.removed_at is null)
     and (me.role = 'owner' or exists (select 1 from public.partner_assignments a where a.partner_member_id = me.member_id and a.tenant_id = p_tenant))
     and (me.role <> 'builder' or public.app_studio_partners_open())
$$;--> statement-breakpoint

-- ── The person proved (as 0186): a Builder, staff or not, always with their live partner step-up, never on passkeys-off
--    alone (security review 2026-11-29, LOW-1). ──
create or replace function app_studio_proved(p_uid uuid, p_tenant uuid, p_staff uuid, p_partner_stepup uuid) returns table (member_id uuid, partner_id uuid)
  language sql stable security definer set search_path = '' as $$
  select p.member_id, p.partner_id from public.app_studio_person(p_uid, p_tenant) p
   where (exists (select 1 from public.platform_staff ps where ps.user_id = p_uid) or public.app_studio_partners_open())
     and ((p_staff is null and p_partner_stepup is null and public.app_passkeys_off() and exists (select 1 from public.platform_staff ps where ps.user_id = p_uid)
            and not exists (select 1 from public.partner_members pm where pm.id = p.member_id and pm.role = 'builder'))
       or (exists (select 1 from public.partner_stepups s where s.id = p_partner_stepup and s.user_id = p_uid and s.partner_member_id = p.member_id and s.expires_at > now())
           and ((p_staff is null and public.app_studio_partners_open())
             or exists (select 1 from public.staff_stepups s where s.id = p_staff and s.user_id = p_uid and s.expires_at > now()
                          and exists (select 1 from public.platform_staff ps where ps.user_id = p_uid)))))
$$;--> statement-breakpoint

-- ── The bound partner's live link on this store (the reserve names it): read in the person's own bind, so neither login
--    reads partner_links for it (V3b K3 tenancy LOW, moved here). ──
create function app_studio_link() returns uuid
  language sql stable security definer set search_path = '' as $$
  select l.id from public.partner_links l join public.app_studio_bound() b on b.tenant_id = l.tenant_id and b.partner_id = l.partner_id
   where l.removed_at is null limit 1
$$;--> statement-breakpoint

-- ── The person's line on their own open session (a Send): a definer, so a Builder needs no INSERT. ──
create function app_studio_say(p_session uuid, p_text text) returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare b record; s record;
begin
  if p_text is null or length(btrim(p_text)) = 0 then raise exception 'bad_input' using errcode = 'P0001'; end if;
  select x.* into b from public.app_studio_bound() x;
  if b.token is null then raise exception 'not_bound' using errcode = 'P0001'; end if;
  select x.id into s from public.studio_sessions x where x.id = p_session and x.tenant_id = b.tenant_id and x.partner_id = b.partner_id
     and x.user_id = b.user_id and x.ended_at is null;
  if s.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  insert into public.studio_messages (tenant_id, partner_id, session_id, kind, text) values (b.tenant_id, b.partner_id, p_session, 'person', p_text);
end $$;--> statement-breakpoint
revoke all on function app_studio_link(), app_studio_say(uuid, text) from public, anon, authenticated, service_role, frata_admin, frata_builder, frata_app;--> statement-breakpoint
grant execute on function app_studio_link(), app_studio_say(uuid, text) to frata_app, frata_builder;--> statement-breakpoint

-- ── frata_builder: reads the columns of its own Studio rows that Studio's page, poll and Send read (the partner policies already restrict every role) and runs a person's
--    Studio definers. No INSERT, UPDATE or DELETE on any Studio table. ──
grant select (id, tenant_id, partner_id, user_id, created_at, ended_at, runtime_id) on studio_sessions to frata_builder;--> statement-breakpoint
grant select (id, tenant_id, partner_id, session_id, sent_at, started_at, ended_at, paused_at, failed_at, failed_reason) on studio_turns to frata_builder;--> statement-breakpoint
grant select (seq, id, tenant_id, partner_id, session_id, kind, text, proposal_id) on studio_messages to frata_builder;--> statement-breakpoint
grant select (id, tenant_id, partner_id, session_id, kind, value, applied_at, refused_at, refused_reason, dismissed_at, brand_proposal_id) on studio_proposals to frata_builder;--> statement-breakpoint
grant select (tenant_id, partner_id, turn_id, name, executed_at, created_at) on studio_tool_calls to frata_builder;--> statement-breakpoint
-- A Builder reads its OWN sessions only, and their rows (tighter than a Lead, whom the partner policy and the code's person
-- filter keep apart): the bound person, read through a definer the policy can call.
create function app_current_studio_user() returns uuid
  language sql stable security definer set search_path = '' as $$ select b.user_id from public.app_studio_bound() b $$;--> statement-breakpoint
revoke all on function app_current_studio_user() from public, anon, authenticated, service_role, frata_admin, frata_app, frata_builder;--> statement-breakpoint
grant execute on function app_current_studio_user() to frata_builder;--> statement-breakpoint
create policy builder_rows on studio_sessions for select to frata_builder
  using (tenant_id = app_current_tenant() and app_member_role() = 'builder' and user_id = app_current_studio_user());--> statement-breakpoint
create policy builder_rows on studio_turns for select to frata_builder using (tenant_id = app_current_tenant() and app_member_role() = 'builder'
  and session_id in (select s.id from studio_sessions s where s.user_id = app_current_studio_user()));--> statement-breakpoint
create policy builder_rows on studio_messages for select to frata_builder using (tenant_id = app_current_tenant() and app_member_role() = 'builder'
  and session_id in (select s.id from studio_sessions s where s.user_id = app_current_studio_user()));--> statement-breakpoint
create policy builder_rows on studio_proposals for select to frata_builder using (tenant_id = app_current_tenant() and app_member_role() = 'builder'
  and session_id in (select s.id from studio_sessions s where s.user_id = app_current_studio_user()));--> statement-breakpoint
create policy builder_rows on studio_tool_calls for select to frata_builder using (tenant_id = app_current_tenant() and app_member_role() = 'builder'
  and session_id in (select s.id from studio_sessions s where s.user_id = app_current_studio_user()));--> statement-breakpoint
-- A card's waiting change: its decision only (a Builder sees what became of a card, never the change's record or who).
grant select (id, tenant_id, decision) on brand_proposals to frata_builder;--> statement-breakpoint
create policy builder_rows on brand_proposals for select to frata_builder using (tenant_id = app_current_tenant() and app_member_role() = 'builder'
  and id in (select p.brand_proposal_id from studio_proposals p));--> statement-breakpoint
grant execute on function app_current_partner(), app_studio_partner(uuid, uuid, text, text), app_studio_new_session(),
  app_studio_open_turn(uuid, bigint, bigint, bigint, integer, uuid), app_studio_spend_of(uuid), app_studio_close_turn(uuid, text, text, bigint, bigint),
  app_studio_end_session(uuid, text, bigint), app_studio_settle_ended(uuid, bigint), app_studio_set_vendor(uuid, text, text),
  app_studio_set_key(uuid, uuid) to frata_builder;
