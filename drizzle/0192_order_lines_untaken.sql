-- Speed plan 3·1 (D3; docs/research/2026-11-29-speed/database.md H3). "Paid, but an in-stock line's stock was never
-- taken" (stockShortSql, src/lib/db/order-predicates.ts) is asked of every order the Orders list, its tab counts, the
-- nav pill and Today show. Without an index that holds only those lines, Postgres answered it with a hashed subplan over
-- all of the shop's lines (150k at the 10× seed, through order_lines_variant). Such lines are rare (a sell-out before
-- the capture), so this index is tiny and the subplan reads it instead. The predicate is stockShortSql's, word for word.
create index if not exists order_lines_untaken on order_lines (tenant_id, order_id)
  where kind = 'in_stock' and stock_taken_at is null and removed_at is null;
