<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Project rules (ANGKON)

Read these before changing code. They sit outside the Next.js block above, so `next dev` will not overwrite them.

### Database and environment
- **One database per environment, chosen only by `DATABASE_URL`.** The app connects to exactly that URI. There is no silent rewriting, redirecting or unlock flag. `ALLOW_PRODUCTION_DB_ACCESS` and `DATABASE_URL_DEV` no longer exist; do not reintroduce them.
- **Environment = `NODE_ENV` only** (`development`, `production`, `test`). `next dev` sets development; `next build` / `next start` set production. `APP_ENVIRONMENT`, `VERCEL_ENV` overrides and a "preview" environment no longer exist; do not reintroduce them. Any `next start` deployment, including staging, therefore runs as production.
- **Env files (ShaplaTrade layout):** two committed templates: `.env.example` (local development) and `deploy/production.env.example` (production: Coolify, VPS). `.env` (local) and `deploy/.env.production` (production, copied to the server as `/var/www/angkon/shared/.env`) are private and git-ignored. Keep the production file in `deploy/`, never the project root: Next.js would load it during local builds. Add every new variable to `.env.example`, and to `deploy/production.env.example` when production needs a value. Both templates use the same section order. `npm run env:check` compares `.env` with the template and prints variable names only (add two paths to compare a production file with its template).
- **Startup validation is strict everywhere** (`validateStartupEnv` in `src/server/env/env-schema.ts`, called from `src/instrumentation.ts`). Missing or invalid `DATABASE_URL` or `JWT_SECRET` (min 16 chars) stops the server in development and production. `next build` checks syntax only.
- Logic lives in `src/server/env/` (`app-environment.ts`, `config.ts`, `env-schema.ts`) and `src/server/db/mongodb.ts`. Add new variables to the Zod schema, `config.ts` and the env templates.
- Local `.env`: `PORT=3000`, `DATABASE_URL`, `JWT_SECRET`. `PRIMARY_TENANT_ID` is optional: it defaults to `angkon-main`, the ID existing Meta settings are saved under, so never set it to anything else. Do not set `NODE_ENV` in `.env`.
- Payment (`SSLCOMMERZ_MODE`) and courier (`COURIER_MODE`) modes are independent of the database. Use `sandbox` and `mock` locally.
- Never read, print or commit `.env` files or credentials. Tell the user which database `DATABASE_URL` targets before running anything that writes.

### Code layout
- `src/server/**` is server-only; `src/lib/**` is client-safe helpers only (no database, no secrets). Never import `src/server` from a `"use client"` file.
- New server code goes in the matching `src/server/<domain>/` folder, using `domain/`, `services/`, `repositories/`, `providers/`, `schemas/`, `jobs/`, `utils/` as needed, and an `index.ts` barrel. Do not add new `lib/`, `utils/` or `services/` folders at the top of `src`.
- The MongoDB connection is `@/server/db/mongodb`; the typed config is `@/server/env/config`.

### Security
- Server secrets never get a `NEXT_PUBLIC_` prefix. Do not log secrets, tokens or connection strings.
- Payment success is confirmed only by server-side gateway validation, never by a browser redirect. Webhooks are verified (SSLCOMMERZ validation call, Steadfast HMAC).
- See `SECURITY.md` and `docs/architecture/SECURITY-ARCHITECTURE.md`.

### Verify before saying "done"
Run `npm run typecheck`, `npm run lint`, then `npm run test:all`. That is the whole suite and the same thing CI runs: `test:ts` (every `.test.ts` under `tests/`, `tests/payments/` and `tests/services/`) then `test:mjs` (every `tests/*.test.mjs`, via `scripts/ci-run-test-files.mjs`). Both match by glob, so a new test file is picked up with no script to edit — never add a filename to a test script. `test:unit`, `test:contracts`, `test:payments`, `test:integration`, `test:services` and `test:regression` remain as narrower entry points for running one area, but they are subsets: only `test:all` is complete. New service tests go in `tests/services/` and replace model methods with `t.mock.method` (see `tests/services/helpers/fake-db.ts`); they never connect to a database. Report failures with their output rather than working around them.

### Docs
Operational docs are in `docs/` (see `docs/README.md`). Update them when behaviour changes, and do not describe features the code no longer has.

### Git workflow — standing user preference
- **Never `git commit` or `git push`** (or amend/rebase/reset --hard/tag/force-push) unless the user explicitly asks for that exact action in the current request.
- Leave all changes uncommitted in the working tree; the user commits and pushes.
- Read-only git (`status`, `diff`, `log`, `show`) is fine.
