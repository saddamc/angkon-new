# Three-Project Architecture Audit — 2026-12-04

Read-only audit. No source, schema, env or deployment settings were changed. `.env*` files were not opened.
Evidence labels: **[V]** verified in files, **[A]** assumption, **[U]** unknown / not verifiable from the repo.

Project mapping (classification re-derived from the code, not accepted from the brief):

| Label | Folder | What it actually is |
|---|---|---|
| A | repo root (`✅ Agkon-New`) | ANGKON storefront + admin: one Next.js 16 app, 135 API routes, MongoDB. **Deployed as a long-running container, not serverless** (see 1.A). |
| B | `ShaplaTrade/✅ ShaplaTrade` | Logistics/accounting SaaS: Next.js client + separate Fastify API + PostgreSQL (Prisma). Container deploy via Coolify. |
| C | `PH-Health-Care/PH-Health-Care` | Programming-Hero "PH Health Care" course starter (Express + Prisma + Next.js). Code comments carry lesson numbers (`//58-09`, `//62-02`). Treated as a learning project, not a product. Also contains `tools/` (ToolsVault, a separate pnpm monorepo with web + worker) which was only inventoried, not audited. |

---

## 1. Executive Summary

1. **Project A is not serverless in practice.** Evidence: `Dockerfile` (`CMD npm run start`, port 3000, HEALTHCHECK), `nixpacks.toml` ("for Coolify deployment"), `src/instrumentation.ts` starts an in-process `setInterval` worker (`src/server/jobs/meta-queue-worker.ts:60`), `/api/health` on the live site reported ~20 h process uptime, and responses carry `Server: cloudflare` + `x-powered-by: Next.js`. `vercel.json` (crons, `bom1`) is a leftover/parallel config. The *application* architecture is a Next.js modular monolith; the *deployment* is a single Node container behind Cloudflare. [V]
2. **B is the most mature engineering by a clear margin**: separate typed API, 30 Prisma models / 44 migrations, 29 `$transaction` call sites, refresh/access token separation, per-request account-active check, DB-name guard in tests, deployment doc with migrate-on-start. Missing: CI, external monitoring, multi-instance safety for its in-process schedulers. [V]
3. **A is the most feature-dense and the only one clearly in production** (payments, 3+ couriers, email outbox, Meta CAPI, backups, 108 test files, CI with a Mongo service). Its weaknesses are operational (no APM/alerting, in-memory error buffer, DB-backed rate limiter coupling login availability to Mongo) and structural (MongoDB with 0 multi-document transactions on a payments/stock domain, WordPress-shaped legacy data and static-catalog fallbacks). [V]
4. **C is a tutorial-grade starter**: 0 tests, no Dockerfile/CI, CORS hard-coded to localhost, no helmet, uploads to local disk, no migrations directory. Not production-ready. [V]
5. **The architecture decision for future SaaS is not "serverless vs VPS".** It is "modular monolith on a long-running Node process + managed/owned relational DB". Both A and B already run that way. Serverless would be a regression for A (in-process worker, connection pooling, long webhook/courier jobs) unless those parts are re-platformed first.

---

## 2. Individual Project Architecture Reports

### 2.A Project A — ANGKON (Next.js monolith, MongoDB)

| Area | Finding | Evidence |
|---|---|---|
| Frontend/Backend | Single Next.js 16.3 App Router app; API as route handlers; server code in `src/server/<domain>` (auth, payments, orders, courier, email, jobs, security…) | `src/app/api/**` (135 `route.ts`), `src/server/` |
| DB | MongoDB via Mongoose 9; 24 models, ~59 index declarations; pooled connection cached on `globalThis` with telemetry; **0 uses of `startSession`/`withTransaction`** — consistency relies on single-document atomic ops | `src/server/db/mongodb.ts`, `src/models/`, grep |
| Auth | Customer: scrypt hashing, HMAC-signed session; Admin: custom HMAC token in `httpOnly`, `sameSite=lax`, `secure` in prod cookie (not a standard JWT); cron endpoints: constant-time bearer secret **but `?secret=` query allowed by default** | `src/server/auth/auth.ts:20`, `admin-auth.ts:67`, `src/app/api/admin/login/route.ts:311`, `src/server/security/cron-auth.ts` |
| Background jobs | In-process `setInterval` worker started from `instrumentation.ts` + HTTP cron routes (`courier-sync`, `email-outbox`, `meta-queue`, `meta-sync`). No Redis/BullMQ/queue broker | `src/instrumentation.ts`, `src/server/jobs/`, `src/app/api/cron/` |
| Rate limiting | MongoDB-backed sliding window + progressive lockout; login/register fail **closed** when DB unreachable (this is what produced the live "database connection issue" 503) | `src/server/security/rate-limit.ts` |
| Storage | Cloudinary; sharp WebP conversion on upload (in the other tree; this tree uses Cloudinary delivery helpers) | `src/lib/cloudinary*.ts` |
| Payments | SSLCommerz with attempt state machine, IPN validation, refunds, reconciliation cron | `src/server/payments/` |
| Integrations | Steadfast (+ others stubbed/disabled), Resend, Meta Pixel/CAPI, OpenAI dep | `src/server/courier`, `integrations`, `meta` |
| Observability | In-memory error ring buffer (resets on restart); no Sentry/OTel/pino/winston anywhere | `src/server/observability/error-buffer.ts`, grep for APM libs = none |
| Security headers | CSP, HSTS, X-Frame-Options in `next.config.ts` | `next.config.ts:9-29` |
| Deploy | Dockerfile (Coolify/Docker), nixpacks, `vercel.json`; GitHub Actions CI = typecheck + tests + seed + build; **no CD step, no rollback automation in repo**; `deploy/` folder is empty | `Dockerfile`, `.github/workflows/ci.yml`, `deploy/` |
| Tests | 108 files in `tests/` (89 `.mjs`, 17 `.ts`) + 5 e2e; many `.mjs` are contract/source-text checks rather than behaviour tests [A: sampled, not exhaustively read] | `tests/`, `e2e/` |
| Docs | `docs/` architecture, payments, security, operations, production | `docs/` |

Stage: **production-running, hardening phase.** Technical debt: legacy WordPress-shaped product data (`id`, `meta_data`), static catalog fallback (`src/data/real-products.json`) that can mask DB outages, two overlapping env-isolation models (code still has `APP_ENVIRONMENT`/`ENVIRONMENT_DATABASE_MAP` in `src/server/env/app-environment.ts` while `AGENTS.md` says they were removed [A: another session may be mid-refactor]), 721 source files with mixed `src/lib` vs `src/server` boundaries.

### 2.B Project B — ShaplaTrade (Next.js + Fastify + PostgreSQL)

| Area | Finding | Evidence |
|---|---|---|
| Frontend | Next.js client (372 TS files), TanStack Query/Table, proxies `/api/*` to the backend via rewrites so the browser only talks to one origin | `client/next.config.ts` |
| Backend | Fastify 5 + Zod config validation; 21 feature modules; plugins: helmet, cors, cookie, rate-limit, prisma, jwt, swagger, health-sampler, backup-scheduler | `server/src/app.ts:63-118` |
| DB | PostgreSQL via Prisma; **30 models, 22 enums, 44 migrations**; `migrate deploy` runs in `start.sh`; 29 `$transaction` call sites; 49 `auditLog.create` call sites | `server/prisma/schema.prisma`, `start.sh`, grep |
| Auth | argon2; `@fastify/jwt` with **separate access and refresh secrets**, `type` claim checked, **account-active lookup on every authenticated request** (immediate block effect) | `server/src/plugins/jwt.ts` |
| Jobs | In-process scheduler (`backup-scheduler`, `health-sampler`) via 1-minute interval; no queue broker | `server/src/plugins/backup-scheduler.ts` |
| Backups | `pg_dump`-based module, restore tooling, docs; Google Drive provider honestly returns NOT_CONFIGURED rather than fake success | `server/src/common/backup/`, `docs/database-backup.md` |
| Observability | pino logger, in-memory error buffer, health sampler; no external APM/alerting | `server/src/common/observability/` |
| Deploy | Multi-stage Dockerfile, non-root user, Coolify guide; **no CI workflow found** | `server/Dockerfile`, `server/docs/deployment.md`, find |
| Tests | 29 server test files (Vitest, real DB, guarded to `_test` DB names) + 32 client files incl. security-header tests | `server/tests/setup.ts`, `client/security-headers.test.ts` |
| Git hygiene | `.env*` ignored; server and client each have their own `.git` | `.gitignore` |

Stage: **late build / pre-production or early production [U — deployment state not verifiable]**. Debt: no CI, schedulers assume one instance, `.env.production` files exist on disk (ignored, not read), root `pnpm-workspace.yaml` has placeholder `allowBuilds: …set this to true or false`.

### 2.C Project C — PH-Health-Care (course starter)

| Area | Finding | Evidence |
|---|---|---|
| Backend | Express 5-style modular layout, Prisma/Postgres (multi-file schema, **no `prisma/migrations`**), Stripe webhook with `constructEvent` signature check (good), JWT auth | `56-health-care-server/src/app.ts`, `payment.controller.ts:19` |
| Gaps | CORS origins hard-coded to `http://localhost:3000/3001`; **no helmet**; local `multer.diskStorage` uploads (files present in `uploads/`); `node-cron` job in `app.ts` runs per instance and wraps an un-awaited async call in `try/catch` (rejections uncaught) | `app.ts:21-39`, `helpers/fileUploader.ts`, package.json |
| Rate limits | `express-rate-limit` for api/auth/payment | `app/middlewares/rateLimiter.ts` |
| Env | Raw `process.env` reads, no validation | `config/index.ts` |
| Client | Next.js App Router, 192 files, `jsonwebtoken` used in the Next proxy/server actions | `65-health-care-client/src` |
| Tests/CI/Docker | **0 tests, no CI, no Dockerfile** | find/ls |
| `tools/` | Separate ToolsVault monorepo (web + worker); 2 git commits seen; **not audited** [U] | `tools/package.json` |

Stage: **tutorial / prototype.**

---

## 3. Three-Project Comparison Matrix

| Category | A (Next monolith + Mongo, container) | B (Next + Fastify + Postgres, container) | C (Express starter) |
|---|---|---|---|
| Architecture | Monolith, route handlers | Decoupled API + SPA-style client | Decoupled, tutorial layering |
| Performance | Node warm process (no cold starts) [V from uptime]; fallback-to-static masks DB slowness; response times [U] | Fastify is lighter than Next route handlers; extra proxy hop via rewrites; times [U] | [U], uploads on local disk |
| Scalability | Horizontal needs the in-process worker made single-leader; stateless otherwise (Mongo rate-limit + sessions are shared) | Horizontal needs scheduler leader election; JWT stateless so API scales | Single instance; per-instance cron |
| Database | Mongo pool cached, telemetry; no transactions | Postgres + Prisma, migrations, transactions | Postgres, no migrations |
| Background jobs | In-process timer + HTTP cron; no broker | In-process timers; no broker | `node-cron` in app |
| Real-time | None found | None found | None found |
| File processing | Cloudinary + sharp in request path | Multipart + Cloudinary dependency | Local disk |
| Security | Strong primitives (scrypt, HMAC, CSP, CSRF/idempotency modules); weak: cron `?secret=`, custom token format, availability coupling | Best auth design; helmet + rate-limit | Weakest (no helmet, localhost CORS) |
| Reliability | Health route + backup/restore ops; no alerting | Backup scheduler + restore; no alerting | None |
| Deployment | Docker/Nixpacks + CI (no CD) | Docker + Coolify doc (no CI) | None |
| Monitoring | In-memory buffer only | pino + in-memory + sampler | console.log |
| Cost | One container + Mongo | Two containers + Postgres | n/a |
| Maintenance | Large surface (721 files), many contract tests | Cleaner module boundaries, typed API | Small, untested |
| Vendor lock-in | Low: Docker; Mongo is portable; Cloudinary/Resend/SSLCommerz are swappable adapters | Lowest: Postgres + Docker | Low |

---

## 4. Production Readiness Scorecard (0–10)

Scores reflect repository evidence only. "(U)" = performance/monitoring could not be measured from files.

| Dimension | A | B | C | Notes |
|---|---|---|---|---|
| Architecture quality | 6.5 | 8 | 4.5 | A: clear domain folders but monolith with leaky `lib`/`server` split and dual env models. B: module/plugin boundaries. C: course layout. |
| Code quality | 6 | 7.5 | 4.5 | B has strict TS + lint + prettier configs; A large and uneven; C tutorial code. |
| Security | 6.5 | 7.5 | 4 | See risk register. |
| Performance | 5.5 (U) | 6 (U) | 3.5 (U) | No load tests or timings in any repo (A has `autocannon` dep, no results seen). |
| Scalability | 5 | 6 | 3 | Both A and B block multi-instance on in-process schedulers. |
| Database design | 5.5 | 8 | 5 | A: Mongo without transactions for money/stock; B: relational + migrations + transactions; C: no migrations. |
| Testing | 6 | 7 | 0.5 | A: breadth but source-text tests inflate counts; B: real-DB tests with guard; C: none. |
| Deployment reliability | 5.5 | 6 | 1 | A: CI but no CD/rollback, hybrid configs; B: good Dockerfile + migrate, no CI. |
| Monitoring/observability | 3 | 5 | 1 | A/B have in-memory buffers only. No Sentry/OTel/alerting anywhere. |
| Maintainability | 5.5 | 7.5 | 4 | |
| **Average** | **5.6** | **6.9** | **3.1** | Not weighted. |

---

## 5. Security and Infrastructure Risk Register

| # | Project | Risk | Severity | Evidence | Mitigation |
|---|---|---|---|---|---|
| R1 | A | Login/registration depend on Mongo for rate limiting and fail closed → any DB blip = 503 for all logins (observed live) | High | `rate-limit.ts` `failClosed`, live 503 | Keep fail-closed but add in-memory fallback limiter + alert on `rate_limit.degraded_fail_closed`; fix DB reachability |
| R2 | A | No APM/alerting; errors lost on restart | High | `error-buffer.ts`, no Sentry deps | Add Sentry/OTel + uptime monitor on `/api/health?db=1` |
| R3 | A | Payments/stock without multi-document transactions | Medium | 0 `withTransaction` | Keep atomic single-doc ops; add replica-set transactions for order+stock+payment finalize, or document invariants + reconciliation (partly exists) |
| R4 | A | Cron endpoints accept `?secret=` (leaks into logs/proxies) | Medium | `cron-auth.ts` option default `true` | Default `allowQuerySecret=false` |
| R5 | A | Static catalog fallback hides DB outage and serves stale/incorrect images/prices | Medium | `products.service.ts` fallback, `real-products.json` | Show degraded banner / 503 instead of silent fallback for checkout paths |
| R6 | A | `vercel.json` crons + in-process worker + Dockerfile = ambiguous runtime contract | Medium | files above | Decide one runtime; delete the other config |
| R7 | A | Custom HMAC admin token (no rotation/revocation evidence) | Medium [U] | `admin-auth.ts` | Server-side session/jti list or move to a vetted library |
| R8 | A/B | In-process schedulers double-run if scaled >1 instance | Medium | worker/scheduler code | Leader lock (DB advisory/Mongo lock) or one worker service |
| R9 | B | No CI: tests/typecheck not enforced before deploy | Medium | no workflows | Add GitHub Actions (type-check, lint, vitest with Postgres service) |
| R10 | B | Backups depend on a mounted volume; off-site optional | Medium | `docs/deployment.md`, GD provider NOT_CONFIGURED | Configure off-site (S3/R2) + restore drill |
| R11 | B | Root workspace file has unresolved placeholders (`allowBuilds`) | Low | `pnpm-workspace.yaml` | Set explicit true/false |
| R12 | C | CORS hard-coded to localhost; no helmet; local disk uploads; no migrations/tests/CI | High (if ever deployed) | `app.ts`, `package.json` | Treat as reference only; do not deploy as is |
| R13 | Repo | Unrelated projects inside A's repo folder broke `npm run build` (tsc scanned them) | Medium (fixed by tsconfig exclude, uncommitted) | tsconfig | Move B/C out of the A folder |

---

## 6. Hosting and Cost Comparison

**Pricing caveat:** figures below are approximate list-price ranges recalled from public pricing pages, not looked up today. Verify before budgeting. All amounts USD/month, rounded; they exclude domain, email (Resend), SSLCommerz fees, Cloudinary overage, and engineering time.

**Workload assumptions (A/B-type app):** ~8–15 page views per DAU/day, peak 10–15× average RPS in Bangladesh evening hours, ~2–5 DB queries per request, images served from Cloudinary/CDN (not the app), jobs: courier sync, email outbox, daily backup.

| DAU | Rough peak RPS | A: Coolify/VPS + Mongo | A on Vercel Serverless + Atlas | B: VPS + Postgres |
|---|---|---|---|---|
| 100 | <1 | 1 small VPS (2 vCPU/4 GB) + Atlas free/shared M0–M2 or self-host: **$6–25** | Hobby/Pro $0–20 + Atlas $0–10: **$0–35** (Pro required for commercial use [A]) | 1 VPS runs API+DB+client: **$6–20** |
| 1,000 | 1–5 | VPS 2–4 vCPU/8 GB + Atlas M10 (~$55–60) or self-hosted Mongo: **$25–90** | Pro $20 + function/usage $10–40 + Atlas M10 $57: **$90–130** | VPS + managed Postgres small: **$25–70** |
| 10,000 | 10–50 | 2 app nodes + LB + Atlas M20–M30 (~$140–400): **$250–600** | Usage-based compute starts to dominate; DB connection limits need Atlas pooling/proxy: **$300–900** [A] | 2 API nodes + managed Postgres HA (~$60–200): **$150–450** |
| 100,000 | 100–500 | Needs worker split, Redis/queue, CDN caching, Atlas M40+ (~$750+), likely $1.5k–5k | Per-invocation cost and cold starts matter; heavy admin/webhook jobs hit duration limits; cost often exceeds containers beyond ~10k DAU [A]; $2k–8k | Read replicas/pgbouncer, queue worker, caching: $1k–4k |

Limitations by option: **Vercel** — time-limited functions, no persistent worker (A's in-process worker would silently not run), Mongo connection storms without pooling discipline, egress cost; best for static-heavy, bursty, low-ops. **VPS+Docker/Coolify** — you own patching, backups, uptime; predictable cost; single node is a single point of failure until you add a second. **Managed DB** — removes the biggest operational risk (backups, failover); recommended for both A and B once revenue depends on them. **Redis/queue** — not needed below ~10k DAU for either project; becomes necessary when jobs must survive restarts or run on a separate worker.

---

## 7. Scalability and Migration

**A — what breaks first:** (1) Mongo connectivity/pool and the fail-closed rate limiter (already observed), (2) the in-process worker when a second instance starts, (3) admin order-list queries without proven covering indexes [U], (4) stale static fallback masking problems. *Optimize before scaling:* observability, health with DB check (an uncommitted version exists in another session), leader-locked worker, index review on orders/products, transactions or reconciliation for payment+stock. *Serverless becomes restrictive when:* you need the persistent worker, long courier/webhook jobs, or Mongo pooling control; it becomes expensive past roughly 10k DAU [A]. *VPS/dedicated backend is more appropriate now* because the app already assumes a long-lived process. *Can it carry a growing SaaS?* As a single-tenant storefront yes; as multi-tenant SaaS the `tenantId` pattern exists but isolation is by convention, not enforced [A]. *Migration needed:* none required for runtime; if moving to Postgres, it is a data-model rewrite (high cost) — not recommended unless transactions/reporting needs justify it.

**B — what breaks first:** single API instance with in-process scheduler; Prisma connection count per instance; large report/invoice generation on request path (`reports.service.ts` is ~1000 lines [V]). *Before scaling:* CI, PgBouncer, move scheduler to a leader or worker, load test report endpoints. *Serverless fit:* poor for the API (pdfmake, backups via `pg_dump`, schedulers); the Next client could go serverless. *SaaS growth:* strongest foundation of the three. *Migration:* none needed; add queue (pg-boss or BullMQ) when jobs need durability.

**C — what breaks first:** everything listed in R12. *Migration:* not applicable; rebuild with B's patterns if it becomes a product.

---

## 8. Final Comparative Ranking

**Architectures (independent of the three projects):**

| Question | Best | Why |
|---|---|---|
| Production | Modular monolith or API+client on long-running containers with managed relational DB | Matches what A and B actually run; fewest moving parts |
| Solo developer | Next.js monolith (A's shape) on one container, or Vercel if no background jobs | One repo, one deploy; B's split doubles surface area |
| Growing SaaS | B's shape (separate typed API, Postgres, migrations, audit log) | Relational integrity, transactions, clear boundaries |
| High traffic | Stateless API containers + managed Postgres/Redis + CDN | Horizontal scale without cold-start/connection issues |
| Predictable cost | VPS/Coolify with managed or self-hosted DB | Flat monthly bill; serverless is usage-priced |
| Long-term maintainability | B's shape | Smaller modules, strict config validation, migrations |

**The three actual projects (overall engineering, not architecture):** 1) **B ShaplaTrade** (6.9) 2) **A ANGKON** (5.6) 3) **C PH-Health-Care** (3.1). A is the strongest *in features and live exposure*; B is the strongest *in engineering discipline*.

---

## 9. Recommended Architecture

For future SaaS: **TypeScript monolith-first, long-running Node containers, PostgreSQL (managed or Coolify-managed with off-site backups), Prisma migrations, Zod-validated env, separate worker process once jobs matter, Sentry + uptime checks from day one, CI gate before deploy.** Use B as the template. Keep a Next.js frontend; deploy it on the same VPS or on Vercel if it has no server jobs.

For A (do not rewrite): keep Next + Mongo + container; settle the runtime contract (container only), add monitoring and DB-aware health, and make the worker leader-safe.

---

## 10. Prioritized 30/60/90-Day Roadmap

**Days 0–30 (stability):** (A) fix prod DB reachability (Atlas IP allowlist / `DATABASE_URL` / pool), deploy `/api/health?db=1`, add uptime alert; run the product image path fix (dry run first); move `ShaplaTrade/`, `PH-Health-Care/`, `*.rar` out of A's repo folder and commit the tsconfig exclude; remove `vercel.json` or document why it stays; default `allowQuerySecret=false`. (B) add GitHub Actions CI. (All) add Sentry.
**Days 31–60 (resilience):** (A) leader lock for the worker; replace silent static fallback with explicit degraded mode on checkout; index review on orders/products. (B) off-site backups + restore drill; PgBouncer decision. (A/B) uptime + log aggregation.
**Days 61–90 (scale readiness):** (A) evaluate Mongo transactions for order/stock/payment finalize (needs replica set); load test with `autocannon`; CD with rollback (Coolify tags). (B) queue for durable jobs if volume requires; load-test report/PDF endpoints. (C) archive or rebuild; do not deploy.

---

## Unverified / limits of this audit

Not verified: live response times, Atlas/Cloudflare/Coolify configuration, whether B and C are deployed anywhere, actual test pass rates for B and C (dependencies partially missing when type-checked from the A root), ToolsVault (`tools/`), query plans, and data volumes. Test counts are file counts, not coverage.
