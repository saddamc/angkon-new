# ANGKON vs ShaplaTrade — code and file structure

**Date:** 2026-12-05
**Reference:** `ShaplaTrade/✅ ShaplaTrade` (git-ignored copy inside this repo)
**Constraint:** ANGKON stays **one Next.js app**. Nothing below proposes a separate backend.
**Status:** report. **G2 was applied on 2026-12-05** (see its entry); G1 and G3-G7 are untouched.

---

## 0. First, a correction worth making

ANGKON is **not serverless**. It runs as a long-lived Node process: `next start -H 0.0.0.0 -p 3000`
on Coolify, with a health check at `GET /api/health`, background jobs in `src/server/jobs/`, and a
pooled Mongoose connection (`MONGODB_MAX_POOL_SIZE`). That matters for this comparison: because
ANGKON is a real server, **almost everything ShaplaTrade's backend does structurally, ANGKON can do
too.** The only thing that genuinely does not transfer is the two-package split.

## 1. What the two projects actually are

| | ShaplaTrade | ANGKON |
|---|---|---|
| Shape | pnpm workspace: `server/` (Fastify + Prisma + Postgres) + `client/` (Next.js) | one Next.js 16 app |
| HTTP layer | `modules/<name>/<name>.route.ts` → `.controller.ts` → `.service.ts` | `src/app/api/**/route.ts` (135 files) |
| Domain code | `server/src/modules/` (22 modules) | `src/server/` (20 domains) |
| Cross-cutting | `server/src/common/<concern>/` | `src/server/http/`, `security/`, `observability/` |
| App-wide wiring | `server/src/plugins/` (10 plugins) | `src/instrumentation.ts` + per-route wrappers |
| Config | one `config/index.ts`, one Zod schema | `src/server/env/` (3 files), one Zod schema |
| Tests | `vitest run` — discovers everything | 9 npm scripts with **hand-listed filenames** |
| Client features | `client/src/features/<name>/{api,components}` (18) | `src/components/<area>/` + `src/app/**/_components/` |

**The honest headline: ANGKON's folder *names* are already as good as ShaplaTrade's. The problem is
that ANGKON applies them inconsistently, and ShaplaTrade applies its own pattern to every single
module without exception.** That consistency is the thing worth copying — not the layout.

---

## 2. Ranked gaps

Ordered by what actually costs you time or risk today. Each item says what ShaplaTrade does, what
ANGKON does, and the smallest fix that keeps ANGKON one app.

### G1 — Route handlers hold the business logic (biggest gap)

ShaplaTrade: every module splits `route` (wiring) → `controller` (HTTP in/out) → `service` (logic)
→ `validation` (Zod). A route file is a few lines.

ANGKON: 13 of 135 `route.ts` files are over 200 lines. The largest,
`src/app/api/admin/products/[id]/route.ts` (507 lines), does all of this inside the handler:

- `await requireAdminSessionCore(...)` — auth
- `await connectToDatabase()` — connection
- 9 direct `Product.*` model calls — persistence
- inline Zod parsing with `ZodError` caught by hand — validation
- imports `@/data/real-products.json` and `real-categories.json` — seed data in a live route
- `publishCatalogChange(...)` — cache invalidation

…while `src/server/products/services/` already exists and is bypassed.

**Cost:** logic in a route handler cannot be unit-tested without faking a `Request`. This is
precisely why ANGKON's suite leans on `.mjs` contract tests that re-implement behaviour instead of
importing it.

**Fix (one app):** keep `route.ts` as the only thing Next.js sees, and make it ~15 lines — parse,
call a service, return. Move the body into `src/server/products/services/`. ANGKON already has the
plumbing for this: `src/server/http/with-admin-route.ts`, `with-customer-route.ts`,
`with-public-route.ts`, `with-webhook-route.ts`, `api-response.ts`, `service-result.ts`. The
pattern is built; it just is not used by the big routes.

### G2 — The test suite has no single source of truth — FIXED 2026-12-05

ShaplaTrade: `"test": "vitest run"`. Add a file, it runs. Nothing to remember.

ANGKON: three different definitions of "the tests", none a superset of the others.

1. `npm run test:all` chains 6 scripts. `test:unit` and `test:contracts` **name 21 files by hand**.
2. `scripts/ci-run-test-files.mjs` globs only `*.test.mjs` (89 files).
3. `.github/workflows/ci.yml` runs the globber, then `npx tsx --test tests/*.test.ts tests/payments/*.test.ts`.

Verified consequences:

- **4 TypeScript test files are in no npm script at all** — so `npm run test:all` never runs them:
  `customer-cancellation-eligibility.test.ts`, `invoice-pdf-and-email-delivery.test.ts`,
  `p4-security-hardening.test.ts`, `shapla-observability-and-env.test.ts`.
  (CI's `tests/*.test.ts` glob does catch these four. Locally, nothing does.)
- **CI never runs `tests/services/*.test.ts`** — the 285 service tests, the newest and best-isolated
  part of the suite, are absent from `ci.yml`.
- **CI never runs `npm run lint`.** Typecheck, tests, seed, build — no lint step.

**Applied:** `test:all` is now `test:ts && test:mjs`, both glob-based and split by *runner*, not by
hand-maintained list. `test:ts` globs `tests/*.test.ts`, `tests/payments/*.test.ts` and
`tests/services/*.test.ts`; `test:mjs` is `scripts/ci-run-test-files.mjs`. Together they reach all
142 test files — verified by enumeration. `ci.yml` gained a `Lint` step and now calls
`npm run test:ts`, so the 285 service tests run in CI. The six narrower suites stay as
single-area entry points. Verified: typecheck clean, lint 0 errors, 539 TypeScript tests pass,
89/89 mjs files pass.

### G3 — Layering is applied to 1 domain out of 20

ShaplaTrade: all 22 modules have the same six files. No exceptions.

ANGKON: `src/server/payments/` is excellent — `domain/`, `services/`, `repositories/`, `schemas/`,
`providers/`, `jobs/`, `utils/`, `config/`, `tokens/`, `reconciliation/`. That is the standard
AGENTS.md describes. But across the other 19 domains:

- `services/` — 5 of 20 (`categories`, `orders`, `payments`, `products`, `users`)
- `schemas/` — 4 of 20
- `domain/` — 2 of 20 (`meta`, `payments`)
- `repositories/` — **1 of 20** (`payments` only)
- `index.ts` barrel — 15 of 20 (missing: `catalog`, `db`, `email`, `migrations`, `observability`)

`email/`, `settings/`, `catalog/`, `observability/`, `migrations/` are flat files with no internal
structure at all.

**Fix (one app):** don't retrofit all 19. Pick the rule "a domain gets `services/` the moment a
route would otherwise exceed ~80 lines", apply it as you touch each domain, and add the 5 missing
barrels. `payments/` is the reference implementation to point at.

### G4 — Mongoose models sit outside `src/server/`

ShaplaTrade: the Prisma client is reached only through `common/prisma/`; no module imports a
database client directly.

ANGKON: all 24 models live in `src/models/` — outside `src/server/`, despite being strictly
server-only (they import `mongoose`). They are imported directly from route handlers 100+ times
(`@/models/Order` alone: 41 import sites).

AGENTS.md says *"`src/server/**` is server-only"* and *"New server code goes in the matching
`src/server/<domain>/` folder"*. `src/models/` predates that rule and contradicts it. **No client
component imports a model** — I checked, that boundary is clean. The issue is placement and the
missing repository layer, not a leak.

**Fix (one app):** either move `src/models/` → `src/server/db/models/`, or document `src/models/`
in AGENTS.md as a deliberate server-only exception. Right now the rule and the tree disagree, which
is worse than either choice. A codemod on the `@/models/` alias makes the move mechanical.

### G5 — Three client files import from `src/server/` at runtime

AGENTS.md: *"Never import `src/server` from a `"use client"` file."*

10 client files reference `@/server/`. Seven are `import type` — erased at build, harmless, though
still against the letter of the rule. **Three are real runtime value imports:**

| Client file | Pulls from |
|---|---|
| `src/app/admin/orders/_components/whatsapp-modal.tsx` | 6 functions from `@/server/integrations/whatsapp/whatsapp-templates` |
| `src/app/admin/orders/_components/bulk-shipment-modal.tsx` | `normalizeBdPhone` from `@/server/courier/providers/steadfast/utils` |
| `src/app/admin/orders/_components/orders-modals.tsx` | `normalizeBdPhone` (same) |

Both source files are **pure** — `steadfast/utils.ts` has zero imports, `whatsapp-templates.ts`
imports one type. So no secret or DB handle reaches the browser today. But they are shipped into the
client bundle from a folder the rules say is server-only, and nothing stops the next edit to those
files from adding a DB call.

**Fix (one app):** move the pure helpers to `src/lib/` (`src/lib/courier/`, `src/lib/whatsapp/`) and
re-export from `src/server/` if server code also uses them. Zero behaviour change, and it is the
rule rather than an exception. Optionally add an ESLint `no-restricted-imports` rule so this cannot
regress — ShaplaTrade gets this for free from the package boundary; in one app you need the lint rule.

### G6 — No API contract document

ShaplaTrade ships `server/docs/API_CONTRACT.md`, `API_CHANGELOG.md`, `ACCESS_CONTROL.md`,
`ARCHITECTURE.md`, `TESTING.md`, plus Swagger generated by `plugins/swagger.ts`.

ANGKON has a strong `docs/` tree (9 sections: architecture, courier, integrations, operations,
payments, production, security, testing) and `docs/route-map.md` — but no per-endpoint contract and
no changelog. With 135 route files and a brief that says *"Preserve all API contracts"*, the
contract is currently implicit in the code.

**Fix (one app):** a generated `docs/api-contract.md` from the route tree plus each route's Zod
schema is more valuable here than hand-written prose, and it stays true.

### G7 — Client features are organised by component type, not by feature

ShaplaTrade's client mirrors its server one-for-one: 18 `features/<name>/{api,components}` folders
whose names match the server modules (`accounts`, `invoices`, `shipments`, …). To change invoices,
you open one folder.

ANGKON splits the same code three ways: `src/components/<area>/` (13 areas), `src/app/**/_components/`,
and `src/lib/<area>/`. Hooks are global in `src/hooks/` (4 files); state in `src/store/` (2 stores).

This is the *least* urgent item. ANGKON's App Router colocation (`_components`, `_hooks`, `_types`
next to the page) is idiomatic Next.js and arguably better than ShaplaTrade's version for a
Next-only app. The real inconsistency is having **both** conventions at once — `src/components/admin/meta/`
and `src/app/admin/meta/_components/` are the same feature in two places.

**Fix (one app):** pick colocation as the default (it is the Next.js grain), and let
`src/components/` hold only genuinely shared UI (`ui/`, `common/`, `layout/`). Do it per feature
when you are already editing that feature. Do not do it as a sweep.

---

## 3. Where ANGKON is already ahead

Worth saying plainly, because the list above is one-sided:

- **Env handling.** ANGKON's two-template system (`.env.example` + `deploy/production.env.example`,
  same 9-section order) with `npm run env:check` printing names-never-values is better than
  ShaplaTrade's single `config/index.ts`. ShaplaTrade has no equivalent drift check.
- **Startup validation.** `validateStartupEnv` via `src/instrumentation.ts` refuses to boot on a bad
  `DATABASE_URL`/`JWT_SECRET`, and `KNOWN_PUBLIC_SECRETS` refuses a repo-committed secret in
  production. ShaplaTrade validates the schema but has no committed-secret guard.
- **Payments domain.** `src/server/payments/` — 10 sub-folders including `reconciliation/`,
  `repositories/`, `tokens/` — is more thoroughly layered than any single ShaplaTrade module.
- **Route wrappers.** `with-admin-route` / `with-customer-route` / `with-public-route` /
  `with-webhook-route` is the same idea as ShaplaTrade's Fastify plugins, expressed the Next way.
- **Docs breadth.** 9 topic folders vs ShaplaTrade's flat `server/docs/`.
- **Operational docs.** VPS + Coolify deployment guides, `verify:vps`, `verify:environment-isolation`.

---

## 4. Suggested order of work

Nothing here is started. Each is independently shippable.

| # | Item | Effort | Risk | Why first |
|---|---|---|---|---|
| 1 | **G2** — globs instead of filename lists; add `tests/services` + `lint` to CI | small | none | Pure config. Makes every later item safer to verify. |
| 2 | **G5** — move 2 pure helpers to `src/lib/`, add the lint rule | small | none | Closes a stated rule violation. No behaviour change. |
| 3 | **G4** — decide `src/models/`: move, or document the exception | small (decision) / medium (move) | low | AGENTS.md and the tree currently contradict each other. |
| 4 | **G1** — thin the 13 routes over 200 lines, starting with `admin/products/[id]` | medium, per route | **needs tests per route** | Biggest win, but touches live admin behaviour. One route per commit. |
| 5 | **G3** — add the 5 missing barrels; add `services/` as you touch each domain | ongoing | low | Opportunistic, not a sweep. |
| 6 | **G6** — generate `docs/api-contract.md` from routes + Zod schemas | medium | none | Protects the "preserve all API contracts" rule. |
| 7 | **G7** — converge on colocation, per feature, while editing it | ongoing | low | Cosmetic until the other six are done. |

**Explicitly not proposed:** splitting out an Express/Fastify backend, a pnpm workspace, Prisma, or
Postgres. ANGKON stays one Next.js app on Mongoose.

---

## 5. What I verified vs what I inferred

Verified by reading the tree and files:

- route file count (135) and the 13 over 200 lines, with the 507-line file's contents
- the per-domain folder counts in G3 (`services/` 5/20, `repositories/` 1/20, barrels 15/20)
- the 4 test files absent from every npm script
- `ci.yml`'s 8 steps — no `lint`, no `tests/services`
- `ci-run-test-files.mjs` filtering on `.test.mjs` only
- the 10 client→`@/server/` imports, and which 3 are runtime rather than type-only
- `steadfast/utils.ts` having zero imports (so the G5 move is safe)
- no client file imports `@/models/`
- ShaplaTrade's 22 modules all carrying the same file set

Not verified (would need deeper reading):

- whether thinning a given route changes its response shape — that is the per-route test work in item 4
- whether `tests/services/*` passes in a CI container (it passes locally; 285 tests, no DB)
- ShaplaTrade's own test coverage depth — I read its layout, not its assertions
