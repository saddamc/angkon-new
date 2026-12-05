# Coolify Deployment Runbook — Port 3000 & Healthcheck Standardization

This runbook documents the configuration required to deploy ANGKON on Coolify without healthcheck timeouts, 502 errors, or rollback loops.

---

## 1. Root Cause Summary of Previous 502 / Rollback

- **Coolify healthcheck target**: `http://localhost:3000/api/health`
- **Previous Next.js start command**: `next start -H 0.0.0.0 -p 3001`
- **Symptom**: The container started on port `3001`, but Coolify probed port `3000`. Probing an unoccupied port failed with exit code 1 (`connection refused`).
- **Coolify Behavior**: After 3 failed healthcheck attempts, Coolify automatically aborted the deployment, initiated rollback, and returned a Traefik 502 Bad Gateway.

---

## 2. Standardized Configuration

### 2.1 Package Start Script (`package.json`)
The production start script is standardized on port **3000**:
```json
{
  "scripts": {
    "start": "next start -H 0.0.0.0 -p 3000"
  }
}
```

### 2.2 Healthcheck Endpoint (`/api/health`)
A dedicated, lightweight, force-dynamic healthcheck route exists at [src/app/api/health/route.ts](file:///d:/Client%20Project/✅%20Agkon-New/src/app/api/health/route.ts):
- Responds to `GET` and `HEAD` with `HTTP 200 OK`.
- Returns `{ "status": "ok", "uptime": <seconds>, "timestamp": "<ISO>", "port": 3000, "deployment": { "appId": "<8 chars>", "commit": "<7 chars>", "startedAt": "<ISO>" } }`.
- `deployment` names the Coolify application and commit that answered, and when its process started. After a deploy, `commit` must match the pushed commit and `startedAt` must be recent; see "Check which build is live" in [PRODUCTION-DEPLOYMENT.md](PRODUCTION-DEPLOYMENT.md). Exactly one Coolify application may list `angkon.net` / `www.angkon.net` in its Domains.
- Sets `Cache-Control: no-store, max-age=0`.
- Independent of database latency to prevent premature container terminations during cold starts.

### 2.3 Container & Image Configuration
Both Dockerfile and Nixpacks build methods are equipped with healthcheck clients (`curl` and `wget`):

- **Dockerfile**:
  - Base image: `node:22-alpine`
  - Installs: `apk add --no-cache curl wget libc6-compat`
  - Exposes: `EXPOSE 3000`
  - Environment: `PORT=3000`, `HOSTNAME=0.0.0.0`, `NODE_ENV=production`
  - Healthcheck: `HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=3 CMD curl -f http://localhost:3000/api/health || wget -qO- http://localhost:3000/api/health || exit 1`
  - Command: `CMD ["npm", "run", "start"]`

- **nixpacks.toml**:
  - `nixPkgs = ["nodejs_22", "curl", "wget"]`
  - `PORT = "3000"`, `HOSTNAME = "0.0.0.0"`
  - `cmd = "npm run start"`

- **.dockerignore**: Excludes `.git`, `node_modules`, `.next`, and logs to ensure clean and fast builds.

---

## 3. Coolify UI Settings Checklist

When configuring the application in Coolify:

| Setting Field | Expected Value | Purpose |
| :--- | :--- | :--- |
| **Ports Exposes** | `3000` | Informs Traefik which internal port to route container traffic to |
| **Healthcheck Path** | `/api/health` | HTTP probe endpoint |
| **Healthcheck Port** | `3000` | Port probed by Coolify orchestrator |
| **Healthcheck Method** | `GET` | Standard HTTP probe |
| **Healthcheck Start Period** | `30` seconds | Grace period allowing Next.js to compile pages before healthcheck fires |
| **Healthcheck Interval** | `10` seconds | Probe frequency |
| **Healthcheck Retries** | `3` | Attempts before triggering rollback |

---

## 3a. Scheduled Tasks (required)

The app has no in-process scheduler apart from the Meta CAPI queue worker. Payment reconciliation and expiry, courier sync, the email outbox and Meta sync run **only** when something calls their routes. `vercel.json` crons do not run on Coolify. Without these tasks, abandoned online orders keep their reserved stock, missed IPNs are never reconciled, failed emails are never retried, and courier statuses change only through webhooks.

In Coolify, open the application → **Scheduled Tasks** and add one task per row. Each command runs inside the container, where `curl` and `CRON_SECRET` are available. The secret goes **only in the header**: the routes refuse `?secret=` and `?key=`.

| Task | Frequency (cron) | Command |
| :--- | :--- | :--- |
| Payment reconciliation, expiry, refund sync | `*/10 * * * *` | `curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/payments/reconcile` |
| Courier status sync | `*/30 * * * *` | `curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/courier-sync` |
| Email outbox | `*/5 * * * *` | `curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/email-outbox` |
| Meta sync | `0 0 * * *` | `curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/meta-sync` |

The Meta sync also imports the last 30 days of campaign ad spend from Meta (read-only), which the admin Meta Overview and Ads pages show. Without this task the Overview's ad spend stays at 0 unless an admin presses **Sync Insights** on the Ads page. Its outcome is stored as `adSpendImport` in the sync snapshot (`GET /api/admin/meta/sync/status`).

Check each task once with **Run now** and read its log: a JSON body with `"ok": true` means it worked; `401` means the header or `CRON_SECRET` is wrong. Run one replica only, or the in-process Meta CAPI worker runs in each.

## 3b. Release Steps

1. **Environment.** `CRON_SECRET` is required in production: at least 16 characters, different from `JWT_SECRET`, generated fresh (`openssl rand -hex 32`). `JWT_SECRET` must be fresh too. Production refuses to start with either missing or with a value that has appeared in this repository.
2. **Indexes.** Production runs with `autoIndex: false`, so the indexes declared in `src/models` exist only if the migration creates them. From a machine whose `DATABASE_URL` targets the database you are releasing to, first report what is missing (read-only), then create it:
   ```bash
   npx tsx scripts/migrations/2026-12-04-ensure-model-indexes.ts
   npx tsx scripts/migrations/2026-12-04-ensure-model-indexes.ts --apply
   ```
   `--apply` only creates missing indexes; it never drops or changes one. A unique index cannot be built while duplicates exist, and the script names the collection. Resolve the duplicates, then run it again. An index reported as `differs` (same keys, other options) must be fixed by hand. Run it on staging first.
3. **Scheduled tasks** from section 3a exist and their last runs succeeded.
4. **Error reporting.** Set `SENTRY_DSN` (and `SENTRY_ENVIRONMENT=staging` on staging) as described in section 3c.

## 3c. Error Reporting (Sentry)

Server errors go to Sentry when `SENTRY_DSN` is set; without it nothing is sent. It is optional but recommended for production.

1. In Sentry, create a **Next.js** project and copy its DSN.
2. In Coolify → the application → **Environment Variables**, add `SENTRY_DSN=<the DSN>`; on staging also `SENTRY_ENVIRONMENT=staging`. Redeploy.
3. The startup log then shows `Sentry error reporting on (environment: …)`. The DSN itself is never logged.

What is reported (`src/server/observability/error-reporter.ts`):
- uncaught errors in routes, Server Components and actions (`onRequestError` in `src/instrumentation.ts`);
- every ERROR or CRITICAL entry of the error buffer: mapped 5xx responses and background job failures (the same entries `/api/admin/system/errors` lists);
- the 500 paths of payment initiate, retry, refund, IPN and reconciliation, and refund gateway timeouts.

What is never sent: cookies, request headers, request bodies, query strings (payment status tokens travel there), user details and stack-frame variables. Keys that look like secrets (`token`, `password`, `secret`, `authorization`, `val_id`, ...) are replaced with `[redacted]`. 4xx responses are not reported. Browser errors are not reported: there is no client SDK, so the Content-Security-Policy is unchanged.

---

## 4. Safety Invariants

- **Database**: Temporary deployment uses `angkon_dev` replica set, strictly avoiding production `angkon`.
- **Payment Gateway**: SSLCOMMERZ runs in Sandbox mode (`SSLCOMMERZ_MODE=sandbox`, `SSLCOMMERZ_IS_LIVE=false`).
- **Courier**: Steadfast operates in Mock mode (`COURIER_MODE=mock`, `STEADFAST_LIVE_BOOKING_ENABLED=false`).
- **Production DNS**: Unaffected.
