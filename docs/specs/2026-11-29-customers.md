# Customers
Status: built (CM·1, 2026-11-29) · Date: 2026-11-29 · Mockup: https://claude.ai/artifact/P9erqKLYcaYm3Hcb2RLkQg (`docs/mockups/2026-11-29-customers.html`) · Approved: owner, 2026-11-29 (the four recommended calls)

## Goal
North star (1) COD/RTO losses and (6) true profit per order. Before confirming a COD order a merchant asks whether this
person has refused a parcel before; today the answer is a phrase on one order. The owner asked for this module before
store import brings customers over (2026-11-29). Measure: share of COD orders confirmed from a customer page or with its
"came back" count seen, and RTO rate on orders from customers with an earlier refusal, before and after.

## Job
A merchant or her staff look up anyone who has bought (by name or phone), see how often they ordered, what was delivered,
what came back and what they spent, and open their orders.

## Research (2026-11-29; no source carried a date within 12 months, so all are leads [U])
| Product | Taken |
|---|---|
| Shopify Customers | A list with views; a customer page with orders and marketing status. Notes and tags later |
| Interakt | Orders and consent on one page. Chat stays in Inbox |
| GoKwik, Cashfree, Razorpay Magic Checkout | COD risk shown with its reasons; we show refusals in plain words, never a score (`risk.ts`) |
| Frrata Orders (built) | Chips, search, a quick look beside the list, the same row shape on a phone |

## Design (mockup views List, Quick look, Came back, No match, No customers yet)
- Console › Customers, between Orders and Products. Search by name or phone (`cleanMobile` reads +91, 0 and spaces).
  Chips: All, Repeat (two or more delivered), Came back (one or more), New this month (first order this month).
- Columns: customer (name, phone), orders, delivered, came back, spent (delivered orders' net revenue), last order.
  Newest last order first; 50 a page.
- Quick look (desktop beside the list; a page on a phone, `/console/customers/[id]`): call and WhatsApp, three figures,
  first order, how they pay, their order-updates consent with its date and how it was given, EkCode sign-in, their orders
  with each order's state.
- The order page's "Nth order · came back before" links to the customer.

**Owner's calls (recommended in the mockup):** a customer is a phone in this shop; staff see customers (a Builder never);
spent counts delivered orders only; no notes, tags or export in the first version.

## DPDP (owner's call 2026-11-29: decide by the standard, no wait for the CA)
The shop stays the data fiduciary; Frrata is its processor (DPDP Act s.8(2): a fiduciary may engage a processor under a
contract). Moving a shop's own customers and their orders to a new processor for the same purpose (selling to and
delivering for them) needs no fresh consent. What is never carried: a marketing opt-in, which was given under the old
shop's notice; imported and checkout-created customers get no `customer_consents` row, and are asked at their next
checkout under Frrata's notice (unticked, s.6). Imported rows never enter a marketing audience. Data kept is the minimum
the purpose needs (phone, a name, past orders' outcomes), and past orders are deleted after two years.

## Data
- A customer is one `shop_customers` row per `(tenant_id, phone)`. Checkout links every new order to it (`orders.customer_id`),
  creating it when the phone is new (`source = 'checkout'`); EkCode already writes the same row. A backfill links existing
  orders by phone. The name shown is the latest order's.
- Every figure is derived when read, from `orders` (order state from `order-state.ts`, came back from `cameBackSql`,
  spent from net revenue of delivered orders), never stored.
- Consent is read from `customer_consents`; nothing new is stored.

## Design review
- **UI/UX:** one job, no primary action (a read page); search and chips as on Orders; every row opens the quick look;
  states: no customers, no match, one customer, many, phone, no permission (a Builder sees no Customers item).
- **Tenancy:** no new table. `shop_customers` read through `src/lib/queries/customers-list.ts` in `withTenant`; checkout's
  write is the one already granted (insert on `shop_customers`); `orders.customer_id` exists. `frata_builder` holds nothing.
- **Modularity:** pure filters and words in `src/domains/customers/`; reads in `src/lib/queries/`; page under `console/customers/`.
- **SSOT / DRY:** no stored counts; the order-state and came-back predicates are reused, never restated.
- **YAGNI:** no notes, tags, export, segments or erase (signal: two shops ask; erase waits for the CA on GST retention).
- **KISS:** a grouped read over orders by customer id, paged.
- **Scalability / performance:** at the 10× seed (150k orders, about 60k customers) the list is one grouped read on
  `orders (tenant_id, customer_id)`; EXPLAIN and the budget in the plan (`speed-reviewer`).
- **Reliability:** no outbound call.
- **Security:** phones are PII already shown on Orders to the same roles; no export; logs carry `errName` only; search
  input capped and normalised; names render as text.
- **Motion and visuals:** the Orders quick look's pattern.
- **Unit economics:** none.
- **Storefront API:** no change.
- **Blast radius:** checkout's placement transaction (one upsert), the backfill migration, EkCode's Shoppers counts (now
  `source` tells sign-ins apart), the order page's link.

## Phases
| Phase | What |
|---|---|
| CM·1 | Every order linked to a customer; Customers list and quick look |
| CM·2 | Store import brings customers (docs/specs/2026-11-29-store-import.md) |

## Out of scope
Notes, tags, export, campaign segments, erase (signals above), a COD score.
