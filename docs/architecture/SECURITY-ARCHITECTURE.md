# Security Architecture — ANGKON

## 1. Authentication & Authorization Framework

### A. Customer Authentication
* Passwords hashed with Node's `crypto.scryptSync` (random 16-byte salt, 64-byte key) and verified in constant time (`src/server/auth/auth.ts`).
* Session tokens are HMAC-SHA256 signed with `JWT_SECRET` (required in production, at least 16 characters).
* Session cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` in production.
* State-changing browser requests pass a CSRF / cross-origin guard (`src/server/security/csrf.ts`).

### B. Administrative Authorization
* Protected admin routes check a valid admin session token and role. User roles are `customer`, `admin` and `superadmin` (`src/models/User.ts`).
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
