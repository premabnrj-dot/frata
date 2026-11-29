-- Speed plan 3·9 (foreign-key indexes the 10× seed shows on a hot path; Supabase advisor "unindexed foreign key"
-- order_events_undoes, docs/research/2026-11-29-speed/production.md). "Was this event undone?" is asked by
-- rtoRestockedSql's NOT EXISTS (Analytics, Offers, True Profit), by every Undo (work.ts, outcomes.ts, edit.ts), by a
-- paid edit's check (edit-paid.ts) and by the order email sender before each email (order-sender.ts). Without an index
-- on undoes, a lookup without the order walked all of the shop's events (450k at the 10× seed). Undo events are few,
-- so only those rows are indexed.
create index if not exists order_events_undoes on order_events (tenant_id, undoes)
  where undoes is not null;
