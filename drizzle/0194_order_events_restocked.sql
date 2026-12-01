-- Speed plan 3·3 (D4; docs/research/2026-11-29-speed/database.md M1). rtoRestockedSql (src/lib/db/order-predicates.ts)
-- asks, of each order whose return started, whether its came-back event put the stock back. Postgres answered it with a
-- hashed subplan that read ALL of the shop's order events (450k at the 10× seed): a cost that grew with the shop's
-- whole history, not with the window. This index holds only the restocked came-back events, rtoRestockedSql's
-- predicate word for word.
create index if not exists order_events_restocked on order_events (tenant_id, order_id)
  where kind = 'rto' and reason = 'restocked';
