-- ═══ V3b K5 (docs/plans/2026-11-24-v3b-first.md § K5): no stranded credits, a turn always holds its credits, the stale
-- sweep settles what it can read, and a master admin's test lot. ═══════════════════════════════════════════════════════

-- ── The reserve (as 0164), with p_least: a turn asks for its estimate (9) and takes down to p_least (4) when the person's
--    day, the client's budget or the balance holds less; below p_least each refuses as before. It answers the rate it
--    stored, so the turn's ceiling is priced on the same rupee. ──
drop function app_pc_reserve(uuid, uuid, text, uuid, text, text, integer, boolean);--> statement-breakpoint
create function app_pc_reserve(p_uid uuid, p_session uuid, p_stepup text, p_link uuid, p_kind text, p_what text,
  p_estimate integer, p_real boolean, p_least integer default null) returns table (use_id uuid, reserved integer, rate_e4 integer)
  language plpgsql volatile security definer set search_path = '' as $$
declare me record; v_tenant uuid; v_rate integer; v_n integer; v_day timestamptz := (date_trunc('day', now() at time zone 'Asia/Kolkata')) at time zone 'Asia/Kolkata';
  v_budget integer; v_used integer; v_bal integer; v_least integer; v_today integer; v_need integer; v_use uuid := gen_random_uuid(); l record; b record;
begin
  select x.* into me from public.app_pm_live(p_uid) x;
  if me.member_id is null then raise exception 'not_owner' using errcode = 'P0001'; end if;
  perform public.app_partner_need(p_uid, p_session, p_stepup, false);
  select k.tenant_id into v_tenant from public.partner_links k where k.id = p_link and k.partner_id = me.partner_id and k.removed_at is null;
  if v_tenant is null or (me.role <> 'owner' and not exists (select 1 from public.partner_assignments a
      where a.partner_member_id = me.member_id and a.tenant_id = v_tenant)) then raise exception 'not_found' using errcode = 'P0001'; end if;
  if p_kind not in ('preview', 'turn') or p_what is null
     or p_what not in ('start', 'looks', 'home', 'collection', 'product', 'page', 'edit', 'fix', 'preview', 'logo') then
    raise exception 'bad_input' using errcode = 'P0001'; end if;
  v_n := least(120, greatest(1, coalesce(p_estimate, 40)));
  -- A turn may take less than its estimate, down to p_least, when that is all that is left (V3b K5: no stranded credits).
  v_least := case when p_kind = 'turn' and p_least is not null then least(v_n, greatest(1, p_least)) end;
  select r.rate_e4 into v_rate from public.fx_rates r where r.day >= (now() at time zone 'Asia/Kolkata')::date - 4 order by r.day desc limit 1;
  if v_rate is null then raise exception 'rate' using errcode = 'P0001'; end if;
  -- Settled list cost, plus what open uses hold (their credits back to list paise at their loading), so turns running at
  -- once can't pass the day's limit by much (architecture review 2026-11-23).
  if (select coalesce(sum(case when u.closed_at is null then u.reserved * 633 * 10000 / u.loading_bp
                               else u.list_micro * u.rate_e4 / 100000000 end), 0)
        from public.partner_credit_uses u where u.created_at >= v_day) >= 2500000 then
    raise exception 'platform_day' using errcode = 'P0001'; end if;
  set local lock_timeout = '2s';
  perform pg_advisory_xact_lock(hashtextextended(me.partner_id::text || ':credits', 0));
  select coalesce(sum(u.reserved - coalesce((select sum(e.credits) from public.partner_credit_entries e where e.use_id = u.id and e.kind in ('release', 'return')), 0)), 0) into v_today
    from public.partner_credit_uses u where u.member_id = me.member_id and u.created_at >= v_day;
  if v_today + v_n > 300 then
    if v_least is not null and 300 - v_today >= v_least then v_n := 300 - v_today; else raise exception 'person_day' using errcode = 'P0001'; end if;
  end if;
  select bb.credits into v_budget from public.partner_client_budgets bb where bb.partner_id = me.partner_id and bb.link_id = p_link;
  v_used := public.app_pc_link_used(me.partner_id, p_link);
  if v_budget is not null and v_used + v_n > v_budget then
    if v_least is not null and v_budget - v_used >= v_least then v_n := v_budget - v_used; else raise exception 'budget' using errcode = 'P0001'; end if;
  end if;
  perform public.app_pc_debt_draw(me.partner_id, p_real);
  v_bal := public.app_pc_balance(me.partner_id, p_real);
  if v_bal < v_n then
    if v_least is not null and v_bal >= v_least then v_n := v_bal; else raise exception 'balance' using errcode = 'P0001'; end if;
  end if;
  insert into public.partner_credit_uses (id, partner_id, link_id, member_id, kind, what, reserved, estimate, real_money, rate_e4)
    values (v_use, me.partner_id, p_link, me.member_id, p_kind, p_what, v_n, p_estimate, p_real, v_rate);
  v_need := v_n;
  for l in select x.lot_id, x.left_credits from public.app_pc_lots(me.partner_id, p_real) x where x.left_credits > 0 loop
    insert into public.partner_credit_entries (partner_id, kind, credits, lot_id, use_id) values (me.partner_id, 'reserve', -least(l.left_credits, v_need), l.lot_id, v_use);
    v_need := v_need - least(l.left_credits, v_need);
    exit when v_need = 0;
  end loop;
  select * into b from public.partner_billing pb where pb.partner_id = me.partner_id;
  if v_bal >= 50 and v_bal - v_n < 50 and coalesce(b.alert_low, true) and b.low_alerted_at is null then
    update public.partner_billing set low_alerted_at = now() where partner_id = me.partner_id;
    perform public.app_pc_notice(me.partner_id, 'low', 'low:' || me.partner_id || ':' || extract(epoch from now())::bigint);
  elsif v_bal - v_n >= 50 and b.low_alerted_at is not null then
    update public.partner_billing set low_alerted_at = null where partner_id = me.partner_id;
  end if;
  if v_budget is not null and v_used * 100 < v_budget * 80 and (v_used + v_n) * 100 >= v_budget * 80 and coalesce(b.alert_budget, true) then
    update public.partner_client_budgets set warned_at = now() where partner_id = me.partner_id and link_id = p_link and warned_at is null;
    if found then perform public.app_pc_notice(me.partner_id, 'budget_80', 'b80:' || p_link || ':' || extract(epoch from now())::bigint, p_link); end if;
  end if;
  return query select v_use, v_n, v_rate;
end $$;--> statement-breakpoint
revoke all on function app_pc_reserve(uuid, uuid, text, uuid, text, text, integer, boolean, integer) from public, anon, authenticated, service_role, frata_builder, frata_app, frata_admin;--> statement-breakpoint
grant execute on function app_pc_reserve(uuid, uuid, text, uuid, text, text, integer, boolean, integer) to frata_app;--> statement-breakpoint

-- ── Open a turn (as 0171), now refusing one without its credit use (security review 2026-11-24, L3). ──
drop function app_studio_open_turn(uuid, bigint, bigint, bigint, integer);--> statement-breakpoint
create function app_studio_open_turn(p_session uuid, p_ceiling bigint, p_person_cap bigint, p_platform_cap bigint, p_open_cap integer, p_use uuid default null) returns uuid
  language plpgsql volatile security definer set search_path = '' as $$
declare b record; s public.studio_sessions; v_turn uuid; pr record; dr record; v_open integer; v_day text; v_new boolean;
begin
  if p_ceiling is null or p_person_cap is null or p_platform_cap is null or p_open_cap is null
     or p_ceiling <= 0 or p_ceiling > 7500000 or p_person_cap > 50000000 or p_platform_cap > 270000000 or p_open_cap > 70 then
    raise exception 'bad_input' using errcode = 'P0001';
  end if;
  s := public.app_studio_own_session(p_session);
  if s.ended_at is not null then raise exception 'not_found' using errcode = 'P0001'; end if;
  select x.* into b from public.app_studio_bound() x;
  if not exists (select 1 from public.app_studio_proved(b.user_id, b.tenant_id, b.staff_stepup_id, b.partner_stepup_id)) then
    raise exception 'not_bound' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.studio_turns t where t.session_id = s.id and t.ended_at is null and t.paused_at is null and t.failed_at is null) then
    raise exception 'turn_open' using errcode = 'P0001';
  end if;
  v_day := to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD');
  v_new := not exists (select 1 from public.studio_turns t where t.session_id = s.id);
  insert into public.studio_spend_people (day, user_id) values (v_day, s.user_id) on conflict do nothing;
  insert into public.studio_spend_days (day) values (v_day) on conflict do nothing;
  select * into pr from public.studio_spend_people where day = v_day and user_id = s.user_id for update;
  select * into dr from public.studio_spend_days where day = v_day for update;
  if v_new then
    select count(*) into v_open from public.studio_sessions x where x.ended_at is null and x.id <> s.id;
    if v_open >= p_open_cap then raise exception 'sessions' using errcode = 'P0001'; end if;
  end if;
  if pr.reserved_micro + pr.measured_micro + p_ceiling > p_person_cap then raise exception 'person_day' using errcode = 'P0001'; end if;
  if dr.reserved_micro + dr.measured_micro + p_ceiling > p_platform_cap then raise exception 'platform_day' using errcode = 'P0001'; end if;
  insert into public.studio_turns (tenant_id, partner_id, session_id) values (s.tenant_id, s.partner_id, s.id) returning id into v_turn;
  insert into public.studio_turn_keys (turn_id, user_id, staff_stepup_id, partner_stepup_id) values (v_turn, s.user_id, b.staff_stepup_id, b.partner_stepup_id);
  insert into public.studio_spend_turns (turn_id, day, user_id, reserved_micro) values (v_turn, v_day, s.user_id, p_ceiling);
  insert into public.studio_spend_sessions (session_id) values (s.id) on conflict do nothing;
  update public.studio_spend_people set reserved_micro = reserved_micro + p_ceiling where day = v_day and user_id = s.user_id;
  update public.studio_spend_days set reserved_micro = reserved_micro + p_ceiling where day = v_day;
  update public.studio_sessions set last_activity_at = now() where id = s.id;
  -- V3b K5 (security L3): a turn opens only holding the bound person's own credit use, and its USD ceiling is no more than
  -- those credits buy at the use's own rate and loading (credits × ₹6.33 ≥ ceiling × rate × loading).
  if p_use is null or not public.app_studio_turn_use(v_turn, p_use) then raise exception 'no_credits' using errcode = 'P0001'; end if;
  if (select u.reserved::numeric * 633 * 1000000000000 < p_ceiling::numeric * u.rate_e4 * u.loading_bp from public.partner_credit_uses u where u.id = p_use) is not false then
    raise exception 'no_credits' using errcode = 'P0001'; end if;
  return v_turn;
end $$;--> statement-breakpoint
revoke all on function app_studio_open_turn(uuid, bigint, bigint, bigint, integer, uuid) from public, anon, authenticated, service_role, frata_builder, frata_app, frata_admin;--> statement-breakpoint
grant execute on function app_studio_open_turn(uuid, bigint, bigint, bigint, integer, uuid) to frata_app;--> statement-breakpoint

-- ── The stale sweep (as 0177), and for a use whose turn is on an ended session, that session's store, id and runtime id,
--    so the credits run reads its cost and settles it before returning a never-read turn whole (unit economics, c). ──
drop function app_pc_stale_uses(interval, integer);--> statement-breakpoint
create function app_pc_stale_uses(p_older interval, p_limit integer) returns table (id uuid, tenant_id uuid, session_id uuid, runtime_id text)
  language sql stable security definer set search_path = '' as $$
  select u.id, e.tenant_id, e.id, e.runtime_id from public.partner_credit_uses u
    left join lateral (select ss.tenant_id, ss.id, ss.runtime_id from public.studio_spend_turns st join public.studio_turns tn on tn.id = st.turn_id
                         join public.studio_sessions ss on ss.id = tn.session_id
                        where st.credit_use_id = u.id and st.settled_at is null and ss.ended_at is not null limit 1) e on true
   where u.closed_at is null and u.created_at < now() - greatest(p_older, interval '1 hour')
     and not exists (select 1 from public.studio_spend_turns st join public.studio_turns tn on tn.id = st.turn_id
                       join public.studio_sessions ss on ss.id = tn.session_id
                      where st.credit_use_id = u.id and st.settled_at is null and ss.ended_at is null)
   order by u.created_at limit least(p_limit, 200)
$$;--> statement-breakpoint
revoke all on function app_pc_stale_uses(interval, integer) from public, anon, authenticated, service_role, frata_builder, frata_app, frata_admin;--> statement-breakpoint
grant execute on function app_pc_stale_uses(interval, integer) to frata_app;--> statement-breakpoint

-- ── A master admin's lot of free credits for a STAFF test partner (the owner's 30-day test, 2026-11-29): a 'grant' lot
--    beside the free 20 (granted_by, 0182), paying wherever money is real like the free 20, with its own use-by. The
--    partner must be live and its owner Frrata staff; 1 to 1,000 credits, 1 to 90 days; the audit row in the same
--    statement. No app role may run it: it is run once, by the owner, from Supabase's SQL editor (no new screen). ──
create function app_admin_credit_lot(p_staff uuid, p_partner uuid, p_credits integer, p_days integer, p_reason text) returns uuid
  language plpgsql volatile security definer set search_path = '' as $$
declare v_email text; v_id uuid;
begin
  select ps.email into v_email from public.platform_staff ps where ps.user_id = p_staff and ps.role = 'admin';
  if v_email is null then raise exception 'lot: master admins only' using errcode = 'insufficient_privilege'; end if;
  if length(coalesce(btrim(p_reason), '')) < 3 then raise exception 'lot: say why (kept in the activity log)' using errcode = 'check_violation'; end if;
  if p_credits is null or p_credits < 1 or p_credits > 1000 then raise exception 'lot: 1 to 1,000 credits' using errcode = 'check_violation'; end if;
  if p_days is null or p_days < 1 or p_days > 90 then raise exception 'lot: 1 to 90 days' using errcode = 'check_violation'; end if;
  if not exists (select 1 from public.partners pa join public.partner_members pm on pm.partner_id = pa.id
      where pa.id = p_partner and pa.approved_at is not null and pa.declined_at is null and pa.suspended_at is null
        and pm.role = 'owner' and pm.removed_at is null and pm.accepted_at is not null
        and exists (select 1 from public.platform_staff s where s.user_id = pm.user_id)) then
    raise exception 'lot: a live partner whose owner is Frrata staff only' using errcode = 'check_violation'; end if;
  -- At most 1,000 live admin credits a partner at once (unit economics review 2026-11-29: lots would stack).
  if coalesce((select sum(e.credits) from public.partner_credit_entries e where e.partner_id = p_partner and e.kind = 'grant'
      and e.granted_by is not null and e.expires_at > now()), 0) + p_credits > 1000 then
    raise exception 'lot: at most 1,000 live test credits a partner' using errcode = 'check_violation'; end if;
  insert into public.partner_credit_entries (partner_id, kind, credits, expires_at, granted_by)
    values (p_partner, 'grant', p_credits, now() + make_interval(days => p_days), p_staff) returning id into v_id;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    values (null, p_staff, v_email, 'staff', 'credits.lot.grant', p_partner::text,
            jsonb_build_object('credits', p_credits, 'days', p_days, 'lot', v_id, 'reason', left(btrim(p_reason), 240)));
  return v_id;
end $$;--> statement-breakpoint
revoke all on function app_admin_credit_lot(uuid, uuid, integer, integer, text) from public, anon, authenticated, service_role, frata_builder, frata_app, frata_admin;
