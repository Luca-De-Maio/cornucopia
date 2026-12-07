# Cornucopia

[![CI](https://github.com/Luca-De-Maio/cornucopia/actions/workflows/ci.yml/badge.svg)](https://github.com/Luca-De-Maio/cornucopia/actions/workflows/ci.yml)

Online produce shop with a full back office, built as a pilot for a small fresh-produce delivery business in
Buenos Aires. Customers order fruit and vegetables for a scheduled delivery day; staff then buy, pack, label and
deliver those orders, and handle payments, weight adjustments and claims afterwards.

The interesting part is not the storefront but the operational domain behind it: an explicit order state machine,
idempotent checkout, money movements that cannot be applied twice, and a packing/delivery flow driven by QR
labels — all covered by an automated Playwright suite.

> **Nota:** la interfaz y la documentación de negocio en [`docs/`](docs/) están en castellano (rioplatense),
> porque el negocio y el equipo operan en Argentina.

## Tech stack

- **Next.js 16** (App Router, Server Components, Server Actions) + **React 19**
- **TypeScript** (strict)
- **SQLite** via `better-sqlite3` (synchronous, transactional; schema in [`src/lib/db.ts`](src/lib/db.ts))
- **Playwright** for both unit-style tests (Node project) and mobile end-to-end tests (Pixel 7 emulation)
- `qrcode` for bag labels; optional `@anthropic-ai/sdk` for a cart assistant (off by default)
- Node 24 (see `engines` in `package.json`)

## Architecture

```
src/
  app/                 Next.js routes
    page.tsx, checkout/, pedido/[numero]/    storefront, checkout, public order tracking (token link)
    admin/(panel)/     back office: orders, purchasing, packing, labels, route, products, claims, staff, daily close
    b/[codigo]/        bag page opened from a QR label (staff only)
    api/jobs/cierre/   scheduled "close of day" job (secret-protected cron)
    api/futuro/[slug]/ deferred features behind flags (404 unless enabled and implemented)
  components/          UI components
  lib/                 domain logic (framework-agnostic, tested directly)
    orders.ts          order state machine — transition(), audit trail
    data.ts            catalog, quotes, idempotent order creation
    payments.ts        manual payment confirmation with unique receipts
    reajuste.ts        weight-adjustment charges (versioned, payable separately)
    claims.ts          withdrawals, claims, refunds
    bags.ts, packing.ts, delivery.ts   bags, packing stations, QR scans, delivery route
    metrics.ts         daily metrics and versioned daily closings
    staff.ts, auth.ts  staff accounts, roles, sessions, lockout
    notifier.ts        customer notifications as an outbox (one per event)
tests/                 Playwright specs (*.e2e.spec.ts and flow.spec.ts run in a mobile browser)
docs/                  business specs, implementation plan and requirement traceability (Spanish)
scripts/trazabilidad.mjs   checks that every requirement ID in the specs maps to a passing test
```

Business logic lives in `src/lib` as plain functions over a SQLite connection, and every multi-step operation runs
inside a single database transaction. Pages and Server Actions are thin: they authenticate, call a domain function and
render its `{ ok, error }` result.

## Key domain flows

### Order lifecycle

Orders move through an explicit transition table (`EDGES` in [`src/lib/orders.ts`](src/lib/orders.ts)):

```
creado → pagado → confirmado → en_armado → armado → en_reparto → entregado
   ↓        ↓                                            ↓
cancelado  cancelado                                   fallido → reprogramado / cancelado
```

`transition(orderId, to, actor, opts)` is the only way to change an order's status. Each edge declares which actor
kinds (customer, staff, system, webhook) and which staff roles may take it, plus the checks it requires: exact
payment amount, a reason, "before the order cut-off", or that every bag was scanned when loading/delivering. Every
transition writes an `order_events` row, enqueues the customer notification in the same transaction and, on
cancellation, books balance reversals/refunds with unique operation keys so repeating it never moves money twice.
Add-on orders follow their parent order through delivery or cancellation.

### Idempotent checkout

The checkout form carries a one-time `checkout_key`. Order creation stores it together with a hash of the payload:
resubmitting the same form (double tap, retry, back button) returns the existing order instead of creating a second
one, while reusing the key with different contents is rejected. An e2e test clicks "Confirm order" twice and
asserts a single order exists.

### Payments

Until a payment provider is integrated, an admin confirms payments manually with the transfer receipt number.
Receipts are normalized and stored with a `UNIQUE` constraint, so the same receipt cannot confirm two orders, and
the state transition re-validates role, exact amount and expiry inside the same transaction.

### Weight adjustments (reajuste)

Produce sold by weight is packed with its real weight. The difference against the estimate becomes a customer
balance movement: a credit is applied automatically to the next order, while a debt can be issued as a separate,
versioned adjustment charge (one open charge per order, enforced by a partial unique index) that is paid on its own
without touching the original payment, or absorbed into the next order.

### Claims and refunds

Customers can request a statutory withdrawal ("botón de arrepentimiento") without logging in (rate-limited per IP)
and file quality/missing/wrong-item claims within a time window. Claims are bounded by what was actually charged
for each item; small claims can be auto-approved within monthly limits, the rest go to an incidents queue for staff
to resolve with credit, replacement or refund. Refunds require a unique receipt reference.

### Packing, bag labels and delivery

Each order is split into bags (ambient and cold) created idempotently. Packers work bag by bag, entering real
weights; a sample of bags must be checked by a different person than the one who packed them before closing. Thermal labels carry a QR code that only encodes the
bag code — no customer phone or amount — and opening it requires a staff session. Drivers must scan every bag
when loading and at least one at the door to mark an order delivered; admins can override manually and the
override is audited.

### Back office roles

Staff accounts have roles (`admin`, `armador` packer, `repartidor` driver). Passwords and PINs are hashed with
scrypt, sessions are revocable, and logins lock out after repeated failures. Packers never see prices or customer
data; drivers only see the route for paid orders.

## Running locally

Requires Node 24.

```bash
npm ci
npm run dev        # http://localhost:3000 — back office at /admin (user `admin`, local password `verdu-local-dev`)
```

The SQLite database is created and seeded on first run at `data/verdu.db`.

| Variable | Purpose |
|---|---|
| `ADMIN_PASSWORD` | Password for the initial `admin` account. Required in production (min. 10 chars). |
| `DB_PATH` | SQLite file (default `data/verdu.db`). |
| `CRON_SECRET` | Secret for the scheduled close-of-day job. |
| `NEXT_PUBLIC_BRAND`, `NEXT_PUBLIC_WHATSAPP` | Brand name and business WhatsApp number. |
| `CHAT_ENABLED`, `ANTHROPIC_API_KEY` | Optional cart assistant (disabled unless both are set). |

## Testing

```bash
npx playwright install chromium
npm run typecheck  # generates Next.js route types (next typegen), then tsc --noEmit
npm test           # Playwright: starts a dev server on :3100 with a fresh test database
```

The suite has **214 tests** (190 in the Node project that exercise `src/lib` directly against a temporary SQLite
database, and 24 end-to-end tests in an emulated Pixel 7). Test titles start with the requirement ID they cover
(`FO-§6.6`, `REA-03`, …) and state whether they check an allowed (`permite`) or rejected (`rechaza`) behavior;
`npm run trazabilidad` cross-checks those IDs against the specs in `docs/` and the Playwright JSON report.

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs the typecheck and the full suite on
Node 24 for every push to `main` and every pull request.

## Status

Pilot. Not yet in place: a hosted database (SQLite does not persist on serverless hosting), a payment provider
webhook, and the deferred features listed in `src/lib/features.ts`, which stay behind flags until implemented.
