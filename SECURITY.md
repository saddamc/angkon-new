# Security Policy

## Reporting a vulnerability

Report security problems privately. **Do not open a public issue or pull request** for a vulnerability.

- Contact the repository owner directly through the hosting platform.
- Include what you found, steps to reproduce, the affected route or file, and the impact you expect.
- Do not access, change or delete real customer data while testing. Use a local or test database.

Please give the maintainers time to fix a confirmed issue before any public disclosure.

## Supported versions

Only the current `main` branch and the live production deployment receive security fixes.

## Scope

In scope: the storefront, admin panel, API routes under `src/app/api`, the SSLCOMMERZ payment and Steadfast courier integrations, and the deployment configuration in this repository.

Out of scope: the third-party services themselves (MongoDB Atlas, Cloudinary, SSLCOMMERZ, Steadfast, Meta, Coolify), and social-engineering or physical attacks.

## How the application protects data

- **Passwords:** hashed with `scrypt` and a random salt, verified in constant time.
- **Sessions:** HMAC-SHA256 signed tokens (`JWT_SECRET`) in `HttpOnly`, `SameSite=Lax` cookies that are `Secure` in production. State-changing requests also pass a CSRF / cross-origin check.
- **Admin access:** admin routes require an `admin` or `superadmin` session, and admin actions are written to an audit log.
- **Payments:** a payment counts as successful only after a server-to-server validation call to SSLCOMMERZ, never because of a browser redirect. Incoming notifications are stored with a fingerprint so duplicates are ignored.
- **Webhooks and cron jobs:** Steadfast webhooks and cron endpoints are authenticated with a shared secret compared in constant time.
- **Abuse prevention:** MongoDB-backed rate limits on order placement, payment initiation and admin login, with progressive lockout for login.
- **Stored third-party tokens:** Meta access tokens are encrypted at rest.
- **Logging:** sensitive fields are redacted before payment events are stored, and API errors do not return connection strings or credentials.
- **Public health endpoint:** `GET /api/health` is unauthenticated by design (the platform's health check calls it). It reveals the first 7 characters of the deployed git commit, the first 8 of the Coolify application ID and the process start time, so an operator can see which build is live. This is an accepted, low risk: the repository is public, so the commit reveals nothing the source does not, and no secret, host name or connection string is returned. Values that are not plain hex / alphanumeric are reported as `null`.

Details: [`docs/architecture/SECURITY-ARCHITECTURE.md`](docs/architecture/SECURITY-ARCHITECTURE.md).

## Secrets and database handling

- Secrets live only in environment variables: `.env` locally; in production `/var/www/angkon/shared/.env` on the VPS (prepared from the git-ignored `deploy/.env.production`) or the hosting platform's settings. Both files are git-ignored; only `.env.example` is committed.
- The server validates its environment at startup in every environment and refuses to start if `DATABASE_URL` or `JWT_SECRET` (at least 16 characters) is missing or invalid. Error messages name the variable, never its value.
- Server-only secrets must **never** use the `NEXT_PUBLIC_` prefix: `JWT_SECRET`, `CRON_SECRET`, `ENCRYPTION_KEY` / `META_TOKEN_ENCRYPTION_KEY`, `SSLCOMMERZ_STORE_PASSWORD`, `STEADFAST_API_KEY`, `STEADFAST_SECRET_KEY`, `STEADFAST_WEBHOOK_TOKEN`, `STEADFAST_WEBHOOK_SECRET`, and the database URI.
- **The app connects to exactly the database named in `DATABASE_URL`. It never switches or blocks databases for you.** Local development and tests should point at `angkon_dev` or `angkon_test`; production uses `angkon`. Check the database name in the URI before running anything that writes data.
- Set only one of `DATABASE_URL`, `MONGODB_URI` and `MONGODB_URL`. If more than one is set and they disagree, the app refuses to connect.
- Use a separate database user per environment with the least privilege needed, and restrict network access in Atlas.
- If a secret leaks, rotate it immediately (database user, `JWT_SECRET`, encryption key, gateway and courier keys) and review the admin audit log. Rotating `JWT_SECRET` signs everyone out. If `ENCRYPTION_KEY` / `META_TOKEN_ENCRYPTION_KEY` is not set, Meta tokens are encrypted with `JWT_SECRET`, so set a dedicated encryption key before rotating it, or reconnect Meta afterwards.

Backups: [`docs/operations/BACKUP-AND-RESTORE.md`](docs/operations/BACKUP-AND-RESTORE.md). Incidents: [`docs/operations/INCIDENT-RECOVERY.md`](docs/operations/INCIDENT-RECOVERY.md).

## Release checklist

1. `npm run typecheck`, `npm run lint` and `npm run test:all` pass.
2. Production `DATABASE_URL` ends in `/angkon`. `SSLCOMMERZ_MODE` and `COURIER_MODE` are set as intended.
3. `JWT_SECRET` and `CRON_SECRET` are long, random and unique to production.
4. No secret uses the `NEXT_PUBLIC_` prefix.
