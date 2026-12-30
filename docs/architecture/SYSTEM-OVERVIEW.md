# System Overview — ANGKON

## 1. Architectural Mission
ANGKON is a luxury ethnic apparel e-commerce platform built to provide:
1. High-conversion storefront with rapid sub-second page loads.
2. Independent lifecycles for order fulfillment, payments, and courier logistics.
3. Resilient payment and courier operations that prevent duplicate financial charges or double bookings.
4. Zero Redis dependency by utilizing MongoDB atomic operators, TTL indexes, and strict idempotency keys.

---

## 2. High-Level System Architecture

```mermaid
flowchart TD
    Client["Web Browser / Mobile Customer"] --> CDN["Vercel Global Edge CDN"]
    CDN --> NextApp["Next.js 16 App Router (Node.js 20+ Runtime)"]
    
    subgraph DataStore ["Data Persistence Layer"]
        Atlas[("MongoDB Atlas Primary + Replica Set")]
        RateLimitCol[("RateLimitBucket (TTL Index)")]
        IdempotencyCol[("IdempotencyKey (TTL Index)")]
    end
    
    subgraph Integrations ["External Service Integrations"]
        SSL["SSLCOMMERZ Hosted Gateway & IPN"]
        Steadfast["Steadfast Logistics API"]
        Cloudinary["Cloudinary Media API"]
        MetaCAPI["Meta Conversions API (CAPI)"]
    end
    
    NextApp --> Atlas
    NextApp --> RateLimitCol
    NextApp --> IdempotencyCol
    NextApp --> SSL
    NextApp --> Steadfast
    NextApp --> Cloudinary
    NextApp --> MetaCAPI
```

---

## 3. Core Architectural Principles

### A. Three-Tier Status Separation
ANGKON enforces strict separation across business concerns:
* **Order Status (`orderStatus`):** `pending`, `confirmed`, `processing`, `ready_to_ship`, `shipped`, `delivered`, `completed`, `cancelled`, `returned`.
* **Payment Status (`paymentStatus`):** `unpaid`, `advance_pending`, `partially_paid`, `paid`, `failed`, `refund_pending`, `partially_refunded`, `refunded`.
* **Shipment Status (`shipmentStatus`):** `not_booked`, `booking_pending`, `booking_failed`, `booked`, `pickup_pending`, `picked_up`, `in_transit`, `out_for_delivery`, `delivered`, `delivery_failed`, `return_initiated`, `returned`, `cancelled`, `unknown`.

### B. Single-Commit Stock Reservation & Settlement
* Stock is reserved when checkout initiates.
* Stock is committed strictly once upon verified payment confirmation (`commitStockForOrder`).
* If an order is cancelled or times out, stock is released automatically (`releaseStockForOrder`).
  The release is claimed once per order (`stockReleasedAt`) and once per product
  (`stockReleasedProductIds`), so a retry after a partial failure restores only the products not
  yet restored. Tests: `tests/services/stock-release.test.ts`.

### C. Server-Side Gateway Validation
* Client-side callbacks from SSLCOMMERZ are treated as unverified hints.
* Final payment confirmation only occurs after server-to-server validation via SSLCOMMERZ `/validator/api/validationserverAPI.php`.
* Duplicate IPN webhooks are deduplicated using SHA-256 event fingerprinting in `PaymentWebhook`.

### D. Multi-Mode Courier Architecture
* **Mock Mode (Default):** Zero external HTTP calls; deterministic IDs prefixed `MOCK-CID-` and `MOCK-TRK-`; simulated balance of ৳50,000 tagged `[MOCK]`.
* **Live Mode:** Real Steadfast API; requires explicit administrator confirmation (`confirmLiveBooking: true`); test orders (`isTestOrder`, dummy phone/email) are hard-blocked server-side.

### E. Meta Conversions API retries
* A server event is written to `MetaEventLog` before it is sent; the queue worker
  (`drainMetaCapiQueue`, `src/server/meta/capi/queue.ts`) resends queued and retrying entries.
* The entry keeps the visitor's real IP, user agent, `fbp` and `fbc` (`clientContext`), never
  email or phone; those are read from the order. A retry uses the stored values and fills gaps
  from the order's checkout context (`visitorContext`). Nothing is invented: an event without a
  real IP or user agent is sent without them. Tests: `tests/services/meta-queue-user-data.test.ts`.
* A local copy (`next dev`) uses the live database, so it sends nothing to Meta: the browser
  pixel is not loaded, `/api/pixel/events` stores nothing, and `sendMetaCapiEvent` neither logs
  nor sends unless the event carries a test event code. Tests: `tests/meta-local-events-blocked.test.ts`.
* `InitiateCheckout` counts once per cart in a browser session, so reloading `/checkout` adds nothing.
  Only the test event code saved in Meta settings is used; one sent by a browser is ignored.
  Tests: `tests/tracking-consent.test.mjs`.
* Meta cookies are on until the visitor turns them off with "Cookie settings" (footer, privacy page);
  no box opens by itself. After that nothing goes to Meta. Product views and cart additions are then
  only added to daily totals per product (`ProductDailyCount`, `/api/product-counts`), without identity,
  and the admin Product performance report includes them.
