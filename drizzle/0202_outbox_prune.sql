CREATE INDEX "outbox_created_brin" ON "outbox" USING brin ("created_at");--> statement-breakpoint
CREATE INDEX "webhook_events_received_brin" ON "webhook_events" USING brin ("received_at");--> statement-breakpoint
-- =============================================================================
-- Speed plan 3·6 / 3·7 (D8, D10; database lane L4): what is done goes after the reconciliation window, an hour at a time.
--
-- The outbox's sent and dead rows, and every provider's PROCESSED webhook events (only SES's went before), are deleted
-- 30 days after they were made: the window the email plan set for both (0096). Razorpay retries an event for 24 hours,
-- and a processed payload is already trimmed to what reconciliation reads (0043, processEvents). A row still to send or
-- still to process is never deleted, however old. app_email_daily held these deletes as one statement each that walked
-- the whole table (3M outbox rows: 2.9–3.1 s, and a festive month is ~45M); now each call deletes one slice of creation
-- time [p_from, p_to), at most a day and never younger than 30 days by the database's clock, through the BRIN indexes
-- above. p_from null is the backlog before p_to (a cron missed for days): at most 50,000 rows a table a call. The daily
-- cron walks the last days hour by hour (src/lib/outbox/prune.ts).
-- =============================================================================
create or replace function app_prune_done(p_from timestamptz, p_to timestamptz) returns table (outbox_rows int, webhook_rows int)
  language plpgsql volatile security definer set search_path = '' as $$
declare n int := 0; m int := 0; v_to timestamptz := least(p_to, now() - interval '30 days');
begin
  if p_to is null then raise exception 'prune: no end' using errcode = 'invalid_parameter_value'; end if;
  if p_to - p_from > interval '1 day' then raise exception 'prune: a slice is at most a day' using errcode = 'invalid_parameter_value'; end if;
  if p_from is null then
    delete from public.outbox o where o.id in (select x.id from public.outbox x
      where x.created_at < v_to and (x.sent_at is not null or x.dead_at is not null) limit 50000);
    get diagnostics n = row_count;
    delete from public.webhook_events e where e.id in (select x.id from public.webhook_events x
      where x.received_at < v_to and x.processed_at is not null limit 50000);
    get diagnostics m = row_count;
  elsif p_from < v_to then
    delete from public.outbox x where x.created_at >= p_from and x.created_at < v_to and (x.sent_at is not null or x.dead_at is not null);
    get diagnostics n = row_count;
    delete from public.webhook_events x where x.received_at >= p_from and x.received_at < v_to and x.processed_at is not null;
    get diagnostics m = row_count;
  end if;
  return query select n, m;
end $$;
--> statement-breakpoint
revoke all on function app_prune_done(timestamptz, timestamptz) from public, anon, authenticated, service_role;
--> statement-breakpoint
grant execute on function app_prune_done(timestamptz, timestamptz) to frata_app;
--> statement-breakpoint
-- 0096's body without the two deletes above (one rule, one place: app_prune_done).
create or replace function app_email_daily() returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  insert into public.email_daily (day, tenant_id, sent, delivered, bounced, complained, skipped)
    select (m.created_at at time zone 'Asia/Kolkata')::date, m.tenant_id, count(m.sent_at), count(m.delivered_at), count(m.bounced_at), count(m.complained_at), count(m.skipped_at)
      from public.email_messages m where m.created_at >= (v_today - 1)::timestamp at time zone 'Asia/Kolkata'
     group by 1, 2
  on conflict (tenant_id, day) do update set sent = excluded.sent, delivered = excluded.delivered, bounced = excluded.bounced,
    complained = excluded.complained, skipped = excluded.skipped;
  delete from public.email_messages where created_at < now() - interval '180 days';
end $$;
