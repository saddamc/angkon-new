# Security Architecture — ANGKON

## 1. Authentication & Authorization Framework

### A. Customer Authentication
* Passwords hashed with Node's `crypto.scryptSync` (random 16-byte salt, 64-byte key) and verified in constant time (`src/server/auth/auth.ts`).
* Session tokens are HMAC-SHA256 signed with `JWT_SECRET` (required in production, at least 16 characters).
* Production startup (`validateServerEnv` in `src/server/env/env-schema.ts`) refuses a `JWT_SECRET` or `CRON_SECRET` that has been committed to this repository (`KNOWN_PUBLIC_SECRETS`), and requires a `CRON_SECRET` of its own that differs from `JWT_SECRET`. The cron secret is accepted only in the `Authorization: Bearer` header.
* `getRotationKeys` in `src/server/security/token-encryption.ts` still holds legacy literal keys to decrypt older Meta tokens. Remove them after running `/api/admin/meta/security/migrate-tokens` in production.
* Session cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` in production.
* Each customer token carries the account's `sessionVersion` (`src/models/User.ts`). `resolveSessionUserId` and `getCurrentUser` (`src/server/auth/auth.ts`) accept a token only while its version matches the database. Email verification (link or code), password reset and password change bump the version, ending every older session; the caller gets a fresh cookie. Tokens issued before versions existed are accepted only for verified accounts.
* Checkout never signs in an account it created or found for the typed email (`checkoutSessionUser` in `order-create.service.ts`); only a customer who was already signed in keeps a session. The owner reaches the order by verifying the email (link or one-time code).
* An order belongs to the account it is linked to, or to an account whose **verified** email matches the order email (`assertOrderOwnership` in `src/server/payments/services/customer-auth.ts`). An unverified email match grants nothing.
* State-changing browser requests pass a CSRF / cross-origin guard (`src/server/security/csrf.ts`).

### B. Administrative Authorization
* Protected admin routes check a valid admin session token and role. User roles are `customer`, `admin` and `superadmin` (`src/models/User.ts`).
* The database account is authoritative (`requireAdminSessionCore` in `src/server/auth/admin-auth.ts`): on every request the token's identifier must match an active account whose database role is `admin` or `superadmin`. A suspended or demoted administrator is refused at once, even with an unexpired token. The super-admin-only paths (`src/server/auth/admin-paths.ts`: Meta and pixel pages and APIs) are checked against the database role; the edge proxy's token-claim check for the same paths is only a fast path.
* Cron routes that also accept an admin cookie (`authorizeCronOrAdmin` in `src/server/security/cron-auth.ts`, used by `/api/cron/*`) run the same database check.
* Admin operations require explicit tenant identification and write immutable audit logs in `AdminAuditLog`.

---

## 2. Webhook & Gateway Security

### A. SSLCOMMERZ IPN Security
* Direct browser redirects are never used to confirm payment success.
* IPN requests trigger a server-to-server validation call to SSLCOMMERZ with strict credential headers.
* Duplicate IPN deliveries are deduplicated by SHA-256 event fingerprinting:
  ```typescript
  const fingerprint = sha256(`${tran_id}:${status}:${val_id}:${amount}`);
  ```

### B. Steadfast Courier Webhook Security
* Steadfast webhooks must present a valid HMAC-SHA256 `x-steadfast-signature`, a `Bearer` token, or a `?token=` value matching `STEADFAST_WEBHOOK_TOKEN` / `STEADFAST_WEBHOOK_SECRET`, compared in constant time.
* Unknown webhook payloads are safely logged without mutating order financial records.

---

## 3. Distributed Rate Limiting & Abuse Prevention

* Implemented in `src/server/security/rate-limit.ts`, backed by the MongoDB `RateLimitBucket` collection. Keys use hashed IPs and identifiers.
* **Order placement (`POST /api/orders`):** 15 per hour per IP and 6 per hour per email.
* **Payment initiation:** 10 per minute per IP.
* **Admin login:** 5 attempts per 15 minutes per account and 10 per 15 minutes per IP, with progressive lockout (2, 5, then 15 minutes). If the rate-limit store is unavailable, login fails closed with HTTP 503.

---

## 4. Sensitive Data Redaction & Logging Safeguards

* Passwords, credit card numbers, CVVs, API keys, and session tokens are automatically sanitized before writing to logs:
  ```typescript
  export function redactSensitiveData(data: Record<string, unknown>): Record<string, unknown> {
    // Sanitizes 'password', 'card_number', 'api_key', 'secret_key', 'token'
  }
  ```
* Error responses returned to client browsers never expose stack traces or internal connection strings.
