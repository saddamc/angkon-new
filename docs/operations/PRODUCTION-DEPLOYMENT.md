# Production Deployment Runbook — ANGKON

> **VPS deployment is the canonical target.** Follow
> [`VPS-DEPLOYMENT.md`](./VPS-DEPLOYMENT.md) for the full server setup.

## 1. Pre-Deployment Quality Gates

Before initiating a production deployment, all quality gates must pass cleanly:
1. `npm run typecheck` (0 errors)
2. `npm run lint` (0 errors)
3. `npm run build` (0 errors)
4. `npm run test:all` (0 failures)
5. `npm run verify:environment-isolation` (0 failures)
6. `npm run probe:integrations` (Pathao optional inactive)

---

## 2. Production Environment Configuration (VPS)

Put the production values in `/var/www/angkon/shared/.env`, based on
[`deploy/production.env.example`](../../deploy/production.env.example).
A prefilled copy can be kept on your PC as `deploy/.env.production` (git-ignored, not loaded by
local builds). Never commit the completed file.

Minimum critical values:

```env
NODE_ENV=production
DATABASE_URL=<production Atlas URI>
JWT_SECRET=<unique long random secret>
CRON_SECRET=<unique random secret>
NEXT_PUBLIC_SITE_URL=https://angkon.net

SSLCOMMERZ_MODE=live
SSLCOMMERZ_IS_LIVE=true
SSLCOMMERZ_LIVE_STORE_ID=<live store id>
SSLCOMMERZ_LIVE_STORE_PASSWORD=<live store password>

COURIER_MODE=live
STEADFAST_LIVE_BOOKING_ENABLED=true
STEADFAST_BASE_URL=https://portal.packzy.com/api/v1
STEADFAST_API_KEY=<live API key>
STEADFAST_SECRET_KEY=<live secret>
STEADFAST_WEBHOOK_SECRET=<live webhook secret>

CLOUDINARY_CLOUD_NAME=<production cloud>
CLOUDINARY_API_KEY=<production key>
CLOUDINARY_API_SECRET=<production secret>
RESEND_API_KEY=<production key>
```

---

## 3. Deployment Procedure

1. Build and test the release.
2. Deploy it to a new directory under `/var/www/angkon/releases`.
3. Point `/var/www/angkon/current` to the tested release.
4. Restart the `angkon` systemd service.
5. Run post-deployment checks.

Do not deploy by overwriting the active release directory. Keep the previous
release available for rollback.

## 4. Post-Deployment Verification

### Check which build is live (do this first)

`GET https://www.angkon.net/api/health` reports the build that answered:

```json
"deployment": { "appId": "yvtek8k8", "commit": "d135bd7", "startedAt": "2026-12-04T20:02:35.000Z" }
```

* `startedAt` must be a few minutes old after a deploy, and `commit` must match the
  commit you pushed. If either is old, visitors are not reaching the new container.
* `appId` is the first 8 characters of the Coolify application ID (the
  `/application/<id>` part of its URL). It must be the app you deploy to.
* `commit` is the first 7 characters of the git SHA. Coolify provides it at runtime
  as `SOURCE_COMMIT` (`GIT_COMMIT_SHA` is the fallback for other hosts). It is `null`
  when neither is set or the value is not a hex SHA (a placeholder such as `unknown`);
  only then check **Include Source Commit in Build** in the application's settings.

Exactly **one** Coolify application may list `angkon.net` / `www.angkon.net` in its
Domains. On 2026-12-04 an older second application still claimed both domains,
Traefik kept routing to it, and two days of successful deploys never reached
visitors. If `appId` is unexpected, find the other application, remove the
domains from it and stop it.

* Verify the real Steadfast balance in **Admin → Orders** only after live credentials and IP allowlisting are confirmed.
* Test public storefront loading (`/`, `/products`, `/checkout`).
* Confirm Nginx HTTPS and certificate renewal.
* Confirm the VPS scheduler runs payment reconciliation, Meta sync, and courier sync.
* Verify payment success/failure/cancel and duplicate IPN behavior with the sandbox before enabling live traffic.
