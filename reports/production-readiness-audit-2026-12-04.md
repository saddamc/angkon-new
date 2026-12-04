# ANGKON — Production Readiness Audit (independent, read-only)

**Date:** 2026-12-04
**Branch audited:** `refactor/modular-monolith` (HEAD `2881acf`, plus the uncommitted users-module work in the same tree)
**Scope:** whole repository; source, tests, configuration and docs. No database, server or deployment was touched.
**Method:** every finding below was checked against the source file cited. Earlier reports (including `reports/architecture-audit-2026-12-04.md`) and doc claims were not relied on. Where a conclusion depends on production state that this audit could not see (the production database, the real `JWT_SECRET`, the Coolify scheduler), it is labelled **Unverified** and stated as an assumption.

---

## 1. Executive summary

ANGKON is a carefully hardened codebase in places (payment state machine, validator-confirmed IPN failures, atomic stock reservation, durable CAPI ledger with atomic claims, strict startup env validation) and it type-checks, lints with zero errors, builds, and passes 510 of 510 behaviour-suite tests. It is **not production-ready today**. The blocking problems are not cosmetic:

1. **Customer data access is granted on unverified email.** A person who registers (or is auto-registered at checkout) with someone else's email can view and act on that person's orders through the payment pages and APIs, and can hold a 30-day session on an account that later receives the real owner's orders.
2. **Payment settlement is two independent writes with an idempotency guard that skips the second.** If the order update fails after the payment attempt is marked `succeeded`, every retry (IPN, callback, reconciler) treats the payment as done and the paid order is never confirmed. Nothing repairs it.
3. **Production relies on unique indexes that production never creates.** `autoIndex` is off in production and the only index migration omits the indexes that several dedupe/idempotency paths depend on (users' email, webhook inbox, email outbox, Meta ledger, refunds, settings).
4. **No scheduler is configured for the Coolify deployment.** Payment reconciliation and expiry, courier sync and the email outbox only run when an external cron calls them. Coolify docs contain no scheduler at all; `vercel.json` crons do not run on Coolify.
5. **The JWT signing key doubles as the cron secret and is accepted in URL query strings**, and a previously committed JWT secret is still in source and not denylisted.
6. **Admin demotion does not revoke admin access**, and the cron/admin fallback skips the suspension check.

The test suite looks large (1,309 tests) but a third of the test files assert on source text, and the most dangerous code paths (IPN processing, order creation, courier webhooks, ownership checks, CAPI queue drain) have **no behavioural tests**.

**Production readiness score: 48 / 100.**
**Recommendation: NO-GO for a public launch with online payments. A limited COD-only soft launch is possible only after the P0 items in section 8 are fixed and the two unverified Critical items are checked.**

---

## 2. What was run (verified)

| Command | Result |
|---|---|
| `npm run typecheck` | Pass (exit 0) |
| `npm run lint` | Pass: 0 errors, **172 warnings** (unused vars, `any`) |
| `npm run test:unit` | 126 / 126 pass |
| `npm run test:contracts` | 59 / 59 pass |
| `npm run test:payments` | 103 / 103 pass |
| `npm run test:integration` | 91 / 91 pass |
| `npm run test:services` | 131 / 131 pass |
| `node --test tests/*.test.mjs` (regression, **excluding** `steadfast-production-verification.test.mjs`) | 793 / 798 pass, **5 fail** (see 6.4) |
| `npm run build` | Pass (exit 0), 103 static pages |

`steadfast-production-verification.test.mjs` was deliberately not run: it reads `.env` and calls the live Steadfast API with real credentials (see finding M-14). Nothing was written to any database.

---

## 3. Verified architecture

- **Framework:** Next.js 16.4.6 App Router, React 19, Mongoose 9, Zod 4. One Node process (`next start`), Docker (`Dockerfile`) or Nixpacks (`nixpacks.toml`) on Coolify. `vercel.json` still exists with two crons.
- **Layout:** `src/app` (pages + 135 `route.ts` API handlers), `src/server/<domain>` (server-only: auth, orders, payments, courier, meta, products, categories, settings, users, security, http, db, env, jobs, email, observability, operations), `src/lib` (client-safe helpers), `src/models` (24 Mongoose models).
- **Route wrappers** (`src/server/http/`): `withAdminRoute` (session + tenant + DB status + optional superadmin/Meta flag), `withCustomerRoute`, `withPublicRoute`, `withWebhookRoute`. **76 of 135 routes use a wrapper; 59 do not.** `withWebhookRoute` is exported but **used by no route**.
- **Service boundary is partial.** Orders, categories and (uncommitted) users go through `src/server/<domain>/services`. **46 of 135 routes import `@/models/*` directly** and run queries in the handler; the largest are `admin/products/[id]/route.ts` (491 lines, 13 model calls), `admin/meta/domain-verification/check` (364), `admin/login` (338), `pixel/events` (267), `admin/customers` (203), `webhooks/steadfast` (213).
- **Edge guard:** `src/proxy.ts` verifies the admin cookie signature for `/admin*` and `/api/admin*`, enforces superadmin for Meta paths using the **token's** role claim, and applies an Origin check to listed mutation paths.
- **Background work:** only the Meta CAPI queue has an in-process timer (`src/instrumentation.ts` → `startMetaQueueWorker`). Payment reconciliation/expiry/refund sync, courier sync, email outbox and Meta sync run **only** when an HTTP cron route is called.
- **Tenancy:** `tenantId` exists only on Settings and Meta models. Orders, products, users, payments and shipments have **no tenant field**; admin tokens are always issued for one tenant (`admin/login/route.ts`, `authorizedTenants: [primaryTenant]`). The "tenant isolation" in `admin-auth.ts`/`tenant.ts` is a header/query check, not data isolation. For a single-store deployment this is safe; it must not be described as multi-tenant.
- **Data stores:** one MongoDB per environment via `DATABASE_URL` (aliases `MONGODB_URI`/`MONGODB_URL` still accepted, `src/server/env/app-environment.ts:154-203`). `PaymentAttempt` and the legacy `Payment` model are **two schemas on the same `payments` collection** (`src/models/PaymentAttempt.ts:393,427`, `src/models/Payment.ts:188`).

---

## 4. Findings

Severity key: **Critical** = launch blocker with direct money/data/security impact; **High** = must fix before launch; **Medium** = fix soon after launch or before scale; **Low** = hygiene.

### Critical (conditional — depend on production state this audit could not see)

#### C-1. Unique indexes that correctness depends on are probably absent in production — **Unverified**
- `src/server/env/config.ts:370` sets `autoIndex: nodeEnv !== "production"`, so schema-declared indexes are never built in production.
- The only index migration, `scripts/migrations/2026-11-12-payments-shipments-indexes.mjs:39-68`, creates indexes for `orders`, `payments`, `shipments`, `admin_audit_logs`, `ratelimitbuckets` only.
- Not created anywhere for production: `users.email` (unique), `paymentwebhookinboxes.eventFingerprint` (unique), `emaildeliveries.deduplicationKey` (unique), `metaeventlogs {tenantId,eventId,source}` (unique), `payments.validationId` (unique), `paymentrefunds.refundId`/`idempotencyKey` (unique), `settings {tenantId,key}` (unique), `products.id/slug`, `categories.id/slug`, `emailcodes.email`, `shipments.providerShipmentId`, and the TTL indexes on `courierlogs` and `metaeventlogs`.
- Code that silently depends on them: IPN dedupe (`payment-webhook.repository.ts:35-54` relies on E11000), email outbox dedupe, `queueMetaEventInLedger` upsert (`meta/capi/queue.ts:42`), duplicate-account prevention, one-val_id-one-attempt protection.
- **Failure scenario:** two concurrent IPNs both insert inbox rows and both run finalisation; two order-confirmation emails go out; two users rows with the same email; logs grow without TTL.
- **Verify:** run `db.<collection>.getIndexes()` on the production database (read-only) for each collection above.

#### C-2. A formerly committed JWT secret is still in source and is not rejected at startup — **Unverified**
- `src/server/security/token-encryption.ts:56-62` hard-codes `"angkon_secure_jwt_secret_2026"` (plus three other literal secrets). The same string is the default JWT secret in 20+ committed scripts (`scripts/verify-production-meta-settings.mjs:8`, `scripts/_archive/*`) and two regression tests (`tests/route-security.test.mjs:5`, `tests/stage2a-foundation.test.mjs:5`), i.e. it was the real development/legacy JWT secret.
- `validateStartupEnv` only rejects `DEV_JWT_FALLBACK` (`src/server/env/env-schema.ts:370`), not this value.
- **Failure scenario:** if any deployed environment's `JWT_SECRET` is (or was copied from) this value, anyone can mint a `superadmin` admin token (`createAdminToken`, `admin-auth.ts:43-71`) and customer tokens.
- **Verify:** confirm the production `JWT_SECRET` is a fresh random value never used elsewhere; add these literals to a startup denylist.

### High

#### H-1. Order ownership is granted by unverified email match (data exposure + money-moving actions)
- `src/server/payments/services/customer-auth.ts:28-48` (`assertOrderOwnership`): if `order.userId` doesn't match, it accepts **any** session user whose account email equals `order.customer.email` — with no `emailVerified` check.
- Used by: `POST /api/payments/sslcommerz/initiate`, `POST /api/payments/[attemptId]/retry`, `GET /api/payments/[attemptId]/status`, and the page `src/app/account/orders/[orderId]/payment/page.tsx:36-41` (via `customerOwnsOrder`). The page looks orders up by **sequential order number** (`ANG-YYMMDD-NNNN`, `order-number.ts`).
- `POST /api/auth/register` creates an unverified account **and logs it in** (`src/app/api/auth/register/route.ts:52-79`).
- Contrast: `getAccountOrders` (`src/server/auth/account.ts:93-99`), invoices and cancellations require `emailVerified` for email matching. `resolveOrderAccount` explicitly refuses to link orders to an "unverified account with a password" for exactly this reason (`order-create.service.ts:60-66`) — but the ownership check then grants that same account access anyway.
- **Failure scenario:** attacker registers `victim@example.com` before the victim does; victim later checks out as a guest; attacker opens `/account/orders/ANG-261204-0007/payment`, sees amount, transaction id, card brand and status, and can start payment/retry sessions on the victim's order.

#### H-2. Checkout auto-account gives the person typing an email a 30-day session on that email's account
- `src/server/orders/services/order-create.service.ts:68-81` creates a passwordless, unverified `User` for any new checkout email; lines `409-411` and `595-602` then set the customer session cookie for status `"created"`.
- Later guest orders with the same email resolve to `"existing"` and are **linked by `userId`** (`order-create.service.ts:57-66`, `:329-334`), and `getAccountOrders` always shows `userId`-linked orders (`account.ts:95`).
- Sessions are stateless 30-day HMAC tokens with no version/revocation (`src/server/auth/auth.ts:58-80`), so verifying the email later does not log the first person out.
- **Failure scenario:** attacker places a throwaway COD order with the victim's email; every subsequent guest order by the victim (name, phone, address, items) appears in the attacker's account for 30 days. Fix together with H-1: never issue a session for an unverified, auto-created account; add a token version to `User` and check it.

#### H-3. Paid order can be stranded forever after a partial settlement failure
- `FinalizePaymentService.finalize` marks the attempt `succeeded` (`finalize-payment.ts:78-100`) **then** settles the order (`:148-156`) in a separate write; no transaction, no outbox. The codebase has **no** `startSession`/`withTransaction` anywhere.
- If settlement throws, `process-ipn.ts:242-245` marks the inbox row failed and returns 500, so SSLCOMMERZ retries. On retry, `process-ipn.ts:91-99` sees the attempt already succeeded and returns `alreadyProcessed` **without checking the order**. `finalize-payment.ts:62-73` and `reconcile-payment.ts:31-35` do the same.
- **Failure scenario:** a Mongo blip (this app already has dedicated DNS/cooldown handling for exactly these) between the two writes leaves money captured, attempt `succeeded`, order `pending`/`unpaid`, stock never committed, no confirmation email, and no automated repair. Fix: make the "already succeeded" branches re-run an idempotent `settleOrderPayment` when the order is not yet paid, or wrap both writes in a transaction.

#### H-4. No scheduled jobs are configured for the Coolify deployment
- Payment reconciliation/expiry/verification-retry/refund sync (`/api/payments/reconcile`), courier sync (`/api/cron/courier-sync`), email outbox (`/api/cron/email-outbox`) and Meta sync have **no in-process scheduler** (only the CAPI queue does, `src/instrumentation.ts`).
- `vercel.json` schedules two of them — irrelevant on Coolify. `docs/operations/COOLIFY-DEPLOYMENT.md` and `COOLIFY-TEMPORARY-DEPLOYMENT.md` contain no cron/scheduler instructions; only `VPS-DEPLOYMENT.md` (systemd timers) does.
- **Failure scenario:** abandoned online orders keep their reserved stock indefinitely (stock is decremented at order creation, `order-create.service.ts:342-355`); a missed IPN is never reconciled; failed emails are never retried; courier statuses only change via webhooks.

#### H-5. JWT signing key doubles as the cron secret and is accepted in URLs
- `src/server/env/config.ts:270`: `cronSecret = rawCronSecret || jwtSecret || null`.
- Cron/admin routes accept the secret in the query string: `?secret=` (`cron/courier-sync/route.ts:100-107`, `cron/meta-sync/route.ts`, `server/security/cron-auth.ts:39-48` default `allowQuerySecret: true`) and `?key=` (`payments/reconcile/route.ts:30-34`).
- **Failure scenario:** with `CRON_SECRET` unset, a scheduler configured with `?secret=` writes the JWT signing key into proxy/access logs and Coolify request logs; anyone with log access can forge superadmin tokens. Fix: require a distinct `CRON_SECRET` in production (startup error), header-only.

#### H-6. Admin demotion and suspension are not fully enforced
- `requireAdminSessionCore` (`src/server/auth/admin-auth.ts:210-246`) re-reads the account but only checks `isActive`; it returns `authorized: true` with `role: account.role` even when that role is now `"customer"`. `withAdminRoute` (`with-admin-route.ts:76-102`) never checks the role, so a demoted admin keeps full admin API access until the 8-hour token expires (the comment at `admin-auth.ts:210-212` claims the opposite).
- The proxy enforces superadmin from the token claim (`src/proxy.ts:123-131`), so a demoted superadmin keeps Meta-route access through the proxy.
- `authorizeCronOrAdmin` (`cron-auth.ts:55-68`) and `cron/courier-sync/route.ts:111-118` accept any validly signed admin cookie **without** the DB suspension check.
- The account lookup matches `{ email } OR { name }` (`admin-auth.ts:218`, `admin/login/route.ts:105-107`); `name` is not unique, so a customer whose display name equals an admin's email can shadow the lookup.

#### H-7. Checkout and most money-moving endpoints accept unvalidated bodies
- `POST /api/orders` (`src/app/api/orders/route.ts:43-55`, `order-create.service.ts:155-167`) destructures the raw JSON: no Zod schema, no type checks, no length limits on `fullName`, `address`, `orderNotes`, `size`, `color`, `image`, `policyVersion`. `items` is only checked for truthiness/length; a client-supplied `image` URL is stored on the order (`:262-265`).
- Same pattern in `payments/sslcommerz/initiate`, `payments/[attemptId]/refund` (amount/reason only), `payments/[attemptId]/retry`, `account/addresses` (155 lines, no schema), `admin/products/[id]` (491 lines, no schema), `admin/orders/[id]/shipment`, `admin/shipments/*`, `admin/settings/policies`.
- Count: of 135 routes, **99 contain no Zod usage at all** (most are GETs, but the list above are writes).

#### H-8. No external error monitoring or alerting
- Observability is an in-memory ring buffer of 200 entries per process (`src/server/observability/error-buffer.ts:32`) plus `console.*` (≈200 call sites in `src/server` + `src/app/api`). No Sentry/OTel/log shipping in dependencies.
- **Failure scenario:** H-3, failed IPNs, failed refunds and CAPI failures are visible only to someone watching the admin "errors" page of the same container before it restarts.

### Medium

| # | Finding | Evidence |
|---|---|---|
| M-1 | **VALID payment check binds only to the order, not the attempt.** `verifyResult` compares the base order number from the gateway `tran_id`, not the attempt's exact `tran_id`, and never checks whether that `val_id` was already used. Replay of attempt A's `val_id` into attempt B of the same order is stopped only by the `payments.validationId` unique index — which is not in the production migration (C-1). | `verify-payment.ts:89-98`; `PaymentAttempt.ts:398` |
| M-2 | **Steadfast webhook trusts the payload status**, unlike the shared handler that re-fetches from the courier API. A webhook "delivered" can mark a COD order `paid` and commit stock. `applyCourierStatus` defaults `isCourierVerifiedSync` to `true` even for unverified webhook bodies. | `webhooks/steadfast/route.ts:109,145`; `courier/core/sync.ts:44,161-174`; contrast `courier/webhook-handler.ts:126-139` |
| M-3 | **Courier/shipment updates are read-modify-write with no concurrency guard.** Webhook, the async `after()` re-fetch and the cron can process the same shipment concurrently from the same prior status (`shipment.save()`, then `Order.findById`), so transitions and side effects (stock release/commit, COD fields) can be applied twice or lost. | `courier/core/sync.ts:84-131,228-230`; `webhooks/steadfast/route.ts:156-176` |
| M-4 | **Stock release is not idempotent on partial failure.** If `restoreReservedItems` fails midway, `stockReleasedAt` is reset to null and the next retry re-increments the items already restored (over-stock). | `products/stock.ts` `releaseStockForOrder` catch block |
| M-5 | **Fabricated client IP and user agent are sent to Meta** for queued events with no real data (`clientIp: "103.145.132.55"`, a fixed Chrome UA). This misattributes events and is likely a Meta data-policy problem. | `meta/capi/queue.ts:189-205` |
| M-6 | **Refunds:** any `admin` (not only superadmin) can issue gateway refunds; the route does not pass an idempotency key, so a double-submit of a partial refund issues two refunds (the post-reservation check only stops over-refund). | `payments/[attemptId]/refund/route.ts:13-55`; `process-refund.ts:116,170` |
| M-7 | **Inconsistent admin role policy.** `settings/checkout` and `settings/courier` are superadmin-only, but `settings/promo` (discount codes), `settings/shipping`, `settings/policies`, `system/db-diagnostics`, products and refunds are any-admin. `payments/reconcile` comment says superadmin, code allows admin. | `grep superAdminOnly src/app/api`; `payments/reconcile/route.ts:20-22` vs `:42` |
| M-8 | **Background jobs can overlap.** The CAPI in-process lock (`isWorkerRunning`) is per-process; `/api/admin/meta/capi/drain` bypasses it; courier-sync and payment jobs have no lock at all. Per-item claims make CAPI safe, but courier-sync can run concurrently with webhooks (M-3). | `jobs/meta-queue-worker.ts:7-35`; `cron/courier-sync/route.ts` |
| M-9 | **Two Mongoose models on one collection** (`Payment` and `PaymentAttempt` → `payments`) with different schemas and index declarations. Writes through one can drop fields the other expects; it also makes index ownership unclear. | `models/Payment.ts:148,183-188`; `models/PaymentAttempt.ts:393-427` |
| M-10 | **Business logic and DB access still live in routes** (46/135 routes import models). Admin products, shipments, Meta analytics, customers, webhooks, login, tracking and invoice routes bypass service modules, so the same rules are re-implemented (e.g. two HMAC token parsers: `admin/login/route.ts:41-80` and `admin-auth.ts:77-126`, plus a third in `proxy.ts:6-36`; three copies of `safeEqual`). | route table in section 3 |
| M-11 | **Client components import server modules.** `"use client"` files import runtime values from `@/server/courier/providers/steadfast/utils`, `@/server/courier/core/parcel-classifier`, `@/server/integrations/whatsapp/whatsapp-templates` (and types elsewhere). Violates the project rule; one future server-only import in those files breaks the build or leaks code. | `admin/orders/_components/orders-modals.tsx:38,49`, `bulk-shipment-modal.tsx:14`, `whatsapp-modal.tsx:25`, `order-details-content.tsx:50` |
| M-12 | **Docker image hygiene.** Single stage, runs as root, ships devDependencies and the whole build context. `.dockerignore` patterns `.env.*` and `*.log` only match the repo root, and `backups/` (4.9 MB local DB backups), `PH-Health-Care/`, `ShaplaTrade/`, `research_notes/` are not ignored: a local `docker build` copies `deploy/.env.production` and DB backups into the image. Git-based Coolify builds are unaffected because those files are git-ignored. | `Dockerfile`; `.dockerignore` |
| M-13 | **Runtime writes to the source tree.** Category admin services write `src/data/real-categories.json` at runtime (already known); in a container this is lost on redeploy and diverges between replicas. | `categories/services/category-admin.service.ts:112,255,366`; `category.service.ts:29` |
| M-14 | **A regression test calls the live Steadfast API with real credentials read from `.env`.** `npm run test:regression` (and `test:all`) therefore contacts production courier infrastructure from any developer machine. | `tests/steadfast-production-verification.test.mjs:27-46` |
| M-15 | **Order rate limits fail open** when the rate-limit store is unavailable (default `failClosed: false`), and there is no per-order-number or CAPTCHA protection on COD order creation; fake COD orders reserve real stock. | `api/orders/route.ts:84-95`; `security/rate-limit.ts:160-176` |

### Low

| # | Finding | Evidence |
|---|---|---|
| L-1 | Public `/api/health?db=1` returns the database name. | `api/health/route.ts:50-56` |
| L-2 | Payment routes return raw `err.message` on 500 (`initiate`, `retry`). | `payments/sslcommerz/initiate/route.ts:51-52`, `[attemptId]/retry/route.ts:64-65` |
| L-3 | Cron routes accept state-changing `GET` with an admin cookie; `SameSite=Lax` sends the cookie on top-level navigation, so a link can trigger a courier sync. | `cron/*/route.ts` `GET` exports |
| L-4 | Customer and admin tokens share one key and the same `HS256` construction with no `aud`/`typ` separation. Not exploitable today (role and `sub` checks differ), but brittle. | `auth/auth.ts:58-80`; `admin-auth.ts:43-71` |
| L-5 | `trackingUrl` is always a Steadfast URL, even for Pathao/RedX/eCourier shipments. | `courier/core/sync.ts:124-126` |
| L-6 | `Errors.notFound("Administrator not found.")` yields "Administrator not found. not found." (known). | `server/http/api-errors.ts:66` and users service |
| L-7 | Legacy duplicate routes still live (`/api/payment/sslcommerz/ipn` and `/api/payments/sslcommerz/ipn`, two reconcile routes) with slightly different parsing. | `api/payment/**`, `api/payments/**` |
| L-8 | Order route header comment lists "contract bindings checked by tests" — production code shaped to satisfy string-matching tests. | `api/orders/route.ts:16-41` |
| L-9 | 172 lint warnings; `next.config.ts` CSP allows `'unsafe-eval'` and `'unsafe-inline'` scripts. | lint log; `next.config.ts` |
| L-10 | Proxy Origin check does not cover `/api/account/*`, `/api/orders/[id]/cancellation`, `/api/checkout/*` (mitigated by `SameSite=Lax`). | `src/proxy.ts` matcher |

---

## 5. Specific checks requested

| Check | Verdict |
|---|---|
| Business logic still inside API routes | **Yes, widely** — 46 routes query models directly; see M-10. |
| DB calls bypassing service modules | **Yes** — same 46 routes, plus 4 pages/components importing `@/models`. |
| Inconsistent authorization checks | **Yes** — H-1, H-6, M-7, three token verifiers, cron fallbacks without suspension check. |
| Routes accepting unvalidated input | **Yes** — H-7. |
| Duplicate/conflicting service logic | **Yes** — duplicate IPN/reconcile routes, token verifiers, `Payment` vs `PaymentAttempt`, Steadfast webhook vs shared webhook handler (opposite trust rules). |
| Tests that only inspect source text | **Yes** — 44 of 128 test files read source with `readFileSync` and import nothing; ≈2,000 `includes`/`match` assertions on source strings. |
| Race conditions / payment idempotency | H-3, M-1, M-3, M-4, M-6, C-1. IPN failure path, CAPI claims and refund over-draft protection are sound. |
| Background jobs that could run twice | CAPI: safe (atomic claim). Email outbox: claim-token based, safe. Courier sync, payment jobs: no lock (M-8), overlap with webhooks (M-3). |
| Security vulnerabilities / tenant leakage | H-1, H-2, H-5, H-6, C-2. No cross-tenant leakage path because core data is single-tenant (section 3). |

---

## 6. Testing quality

### 6.1 What is genuinely good
- `tests/services/*` (131 tests) exercise real services with mocked models, never a database.
- `tests/payments/*` cover the state machine, initiation, retry, refunds and sandbox simulation behaviourally.
- Stock reservation/release and finalisation have some real calls (`invoice-pdf-and-email-delivery.test.ts:237-289`).

### 6.2 What is weak
- **44 test files are source-text assertions only** (e.g. `payments-enterprise-hardening.test.mjs` — 58 `includes` checks on route source; `order-cancellation-governance`, `payment-and-order-hardening`, `high-severity-audit-fixes`). They prove a string exists, not that the behaviour works, and they lock the code shape (see L-8).
- `tests/payments/payment-ipn.test.ts` tests only fingerprint helpers; `sslcommerz-callback-ipn-workflow.test.ts:126-127` checks that source text contains `FinalizePaymentService.finalize`.

### 6.3 Missing behavioural tests (highest value first)
1. `ProcessIpnService.processWebhook`: duplicate IPN, forged FAILED, VALID with mismatched amount, VALID replayed `val_id` from another attempt, **settlement failure then retry (H-3)**.
2. `assertOrderOwnership` / `customerOwnsOrder` with an unverified account sharing the order email (H-1).
3. `processCustomerOrder`: account creation + session issuance (H-2), idempotency-key replay, out-of-stock rollback, gateway-init failure releasing stock, promo maths.
4. `requireAdminSessionCore` with a demoted or suspended admin, and the cron admin-cookie fallback (H-6).
5. `applyCourierStatus` + both webhook routes: unauthenticated, replayed, concurrent, delivered→paid for COD.
6. `handleCourierWebhook` (Pathao/RedX/eCourier) — currently zero tests.
7. `drainMetaCapiQueue` claim contention and retry/backoff.
8. `releaseStockForOrder` partial failure (M-4).
9. Refund double-submit (M-6).
10. Startup validation rejecting known leaked secrets and missing `CRON_SECRET` in production.

### 6.4 Regression failures (5)
- `meta-domain-verification.test.mjs` tests 5, 6, 8: **live DNS lookups of angkon.net** — environment-dependent, not code regressions.
- `meta-capi-ip-useragent-pairing.test.mjs` and `meta-token-encryption-at-rest.test.mjs`: crash with `ERR_MODULE_NOT_FOUND: Cannot find package '@/server'` because `test:regression` uses plain `node --test`, which cannot resolve the `@/` alias inside imported `.ts` files. These suites never run.
- So the "5 pre-existing Meta failures" are really 3 network-dependent tests and 2 suites that are broken harness-side and provide no coverage.

---

## 7. Deployment configuration (Docker / Coolify)

- Healthcheck targets `/api/health` (liveness only, no DB) — reasonable; `/api/ready` exists for DB readiness.
- `NODE_ENV=production` in both Dockerfile and Nixpacks; startup env validation is strict (`src/instrumentation.ts`). Good.
- Missing: non-root user, multi-stage build, `npm prune --omit=dev`, `.dockerignore` coverage (M-12), scheduler (H-4), `DISABLE_IN_PROCESS_WORKERS` guidance for >1 replica, index migration as a release step (C-1), external log/error sink (H-8).
- `vercel.json` crons are misleading on Coolify and should be removed or documented as unused.

---

## 8. Recommended fixes in priority order

**P0 — before any production traffic**
1. Read-only check of production indexes; extend the migration to every unique/TTL index declared in `src/models` and make it a mandatory release step (C-1).
2. Confirm the production `JWT_SECRET` is fresh; denylist the committed literals at startup; remove the hard-coded fallbacks from `token-encryption.ts` after running the token migration (C-2).
3. Require `emailVerified` in `assertOrderOwnership`; stop issuing sessions for checkout-created accounts; add a token version to `User` checked on every request (H-1, H-2).
4. Make settlement self-healing: in every "attempt already succeeded" branch, call an idempotent `settleOrderPayment` when the order is not paid; or use a Mongo transaction (H-3). Add the test in 6.3 #1.
5. Configure Coolify scheduled tasks (header-auth) for `/api/payments/reconcile`, `/api/cron/courier-sync`, `/api/cron/email-outbox`, `/api/cron/meta-sync`, and document them (H-4).
6. Require a distinct `CRON_SECRET` in production; drop `?secret=`/`?key=` (H-5).
7. Deny admin access when the DB role is not `admin`/`superadmin`; enforce superadmin from the DB role; add the suspension check to cron admin fallbacks (H-6).

**P1 — first week**
8. Zod schemas with length limits for `POST /api/orders`, payment, refund, account, product and shipment writes (H-7).
9. External error reporting and alerting on payment/IPN/refund failures (H-8).
10. Bind VALID verification to the exact `tran_id` and reject reused `val_id` explicitly (M-1).
11. Re-fetch Steadfast status (or treat webhook bodies as unverified) and add conditional updates (`findOneAndUpdate` on prior status) for shipment transitions (M-2, M-3).
12. Fix `releaseStockForOrder` partial-failure double restore (M-4); stop fabricating IP/UA for Meta (M-5).
13. Refund idempotency key from the UI and superadmin-only refunds (M-6); align role policy (M-7).

**P2 — hardening**
14. Move remaining route logic into services; one token verifier; retire legacy payment routes (M-10, L-7).
15. Replace source-text tests with behavioural tests; fix the regression harness alias resolution; move the live Steadfast test out of default suites (6.2–6.4, M-14).
16. Docker: multi-stage, non-root, full `.dockerignore` (M-12); move category data out of the source tree (M-13).
17. Remaining Low items.

---

## 9. Final deployment recommendation

**Do not deploy ANGKON to production with SSLCOMMERZ live payments in its current state.**

The core flows are better engineered than most projects of this size, and the build/type/lint/test gates are green. But green gates here are partly an artefact of tests that read source text instead of running it. Verified defects allow customer order data to be reached through an unverified email, can strand paid orders without any recovery path, and depend on database indexes and schedulers that the documented Coolify deployment does not provide. Two further issues (index state and the historic JWT secret) could be launch-critical and must be checked against the real production environment.

After the seven P0 items are fixed and verified, a **COD-only soft launch** is defensible. Enable live online payments only after P0 plus items 8–11 of P1 are complete and covered by behavioural tests.

---

### Facts vs assumptions

- **Verified from source/tests/commands:** all findings except where marked Unverified; all command results in section 2.
- **Unverified (production state not visible to this audit):** which indexes exist in the production database (C-1); the production `JWT_SECRET` value and whether `CRON_SECRET` is set (C-2, H-5); whether a Coolify scheduler was configured outside the repo (H-4); whether more than one replica runs.
