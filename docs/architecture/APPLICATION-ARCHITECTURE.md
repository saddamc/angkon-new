# Application Architecture — ANGKON

## 1. Directory & Codebase Layout

```text
src/
├── app/                        # Next.js 16 App Router Routes
│   ├── (storefront)/           # Customer facing pages: /, /products, /cart, /checkout
│   ├── account/                # Customer account pages: orders, tracking, profile
│   ├── admin/                  # Administrative UI: orders, payments, couriers, settings
│   │   ├── orders/             # Order management dashboard, drawer, filters, modals
│   │   ├── payments/           # Financial transactions, attempts, timeline, refunds
│   │   ├── courier/            # Logistics overview, Steadfast balance, presets
│   │   └── settings/           # Policy, courier, payment, and checkout configurations
│   └── api/                    # REST API Endpoints
│       ├── admin/              # Protected admin routes (requireAdminSessionCore)
│       ├── checkout/           # Checkout configuration & initiation
│       ├── cron/               # Scheduled tasks (reconciliation, meta-sync)
│       ├── payment/            # Customer payment callbacks & redirects
│       ├── payments/           # Admin payment actions (reconcile, refund, retry)
│       └── webhooks/           # Gateway & courier webhooks (SSLCOMMERZ, Steadfast)
├── components/                 # Shared UI & layout components
│   ├── admin/                  # Specialized admin components
│   └── ui/                     # Primitives (Radix UI, Tailwind CSS)
├── lib/                        # Client-safe helpers only (safe to import from "use client" files)
│   ├── api/                    # Browser product client (products.service.ts → /api/products)
│   ├── cloudinary/             # Delivery-URL builders (no secrets, no SDK)
│   ├── courier/                # Pure courier tracking labels / URLs
│   ├── meta/                   # Catalog helpers & metric definitions (pure)
│   ├── orders/                 # workflow.ts: order status rules shared by UI and server
│   ├── seo/                    # JSON-LD, category & product SEO
│   ├── storefront/             # Price, HTML, size-chart, category display helpers
│   └── utils.ts, public-env.ts, shipping.ts, payment-methods.ts, ...
├── models/                     # Mongoose schemas (Order, PaymentAttempt, Shipment, ...)
├── server/                     # Server-only business logic (never imported by client code)
│   ├── auth/                   # Sessions, admin auth, account validation
│   ├── catalog/                # Catalog version stamp & storefront revalidation
│   ├── categories/, products/  # Admin CRUD services + cached storefront queries
│   ├── courier/                # core/, providers/ (Steadfast, Pathao, ...), mock/
│   ├── db/                     # MongoDB connection (mongodb.ts) & DNS fallback
│   ├── email/                  # Email templates, outbox, account & invoice emails
│   ├── env/                    # NODE_ENV resolver, Zod schema, typed config
│   ├── http/                   # Route wrappers (with-admin-route, with-webhook-route, ...)
│   ├── integrations/           # Cloudinary, Resend, WhatsApp adapters
│   ├── jobs/                   # Background workers (courier sync, Meta queue, email outbox)
│   ├── meta/                   # capi/, catalog/, domain/, graph/, marketing/, pixel/
│   ├── orders/                 # services/, schemas/, invoice/ (order workflow rules: lib/orders)
│   ├── payments/               # domain/, services/, repositories/, providers/, tokens/,
│   │                           #   reconciliation/, jobs/, utils/
│   ├── security/               # Rate limit, CSRF, idempotency, token encryption
│   └── users/                  # Administrator accounts: schemas/, services/
└── types/                      # Shared TypeScript interfaces
```

**Import rules**
- `src/server/**` is server-only. Client components (`"use client"`) must not import it.
- `src/lib/**` must stay client-safe: no database, no secrets, no Node-only APIs.
  ESLint enforces this: `src/components`, `src/hooks`, `src/store` and `src/lib` may only
  import **types** from `src/server`. Shared pure logic (like the order workflow) lives in `src/lib`.
  There are no exceptions: Server Components read products through `src/server/products/storefront.ts`,
  browser code through `src/lib/api/products.service.ts` (which only calls `/api/products`).
- A domain folder under `src/server` uses the same sub-folders where needed:
  `domain/` (pure rules and state machines), `services/` (use cases), `repositories/`
  (database access), `providers/` (external APIs), `schemas/` (validation), `jobs/`,
  `utils/`, with an `index.ts` barrel.
- API routes stay thin: check the session, read the request, call a service, return its
  result. A service returns `{ status, data }` (`src/server/orders/services/service-result.ts`)
  and never touches `NextRequest`; the route passes the actor's user, tenant, IP and user agent.
  Example: `src/app/api/admin/orders/[id]/route.ts` →
  `src/server/orders/services/admin-order-update.service.ts`. All `/api/admin/orders/**`
  and `/api/admin/categories/**` routes follow this pattern (categories:
  `src/server/categories/services/category.service.ts` and `category-admin.service.ts`).
  The `/api/admin/users/**` routes call `src/server/users/services/admin-user.service.ts`,
  which throws `Errors.*` (409, 404, 400) for `withAdminRoute` to map to JSON instead of
  returning a `ServiceResult`; rate limiting and body parsing stay in the routes.
  A service returns the shared `ServiceResult` from `src/server/http/service-result.ts`.
  Many routes in other domains still query models directly and are being moved the same way.
- Admin routes are wrapped in `withAdminRoute` (`src/server/http/with-admin-route.ts`). It
  runs `requireAdminSessionCore` (401 / 403 exactly as that function returns them),
  connects to the database and passes `{ user, tenantId, params, ... }` to the handler.
  A route that must keep an older error body passes
  `onError: plainErrorResponse(logLabel, message, { status })`; otherwise unexpected errors
  go through `mapErrorToResponse` (`{ error, code, requestId }`).
- Request bodies of the admin order write routes are described by Zod schemas in
  `src/server/orders/schemas/admin-order-bodies.schema.ts` and read with
  `readAdminOrderBody`. They accept what the routes accepted before, except three
  approved rules: `customerAgreed`, `forceCourierOverride` and `confirmOfflineCollection`
  must be real booleans, and a manual payment `amount` must be a number or a string. A
  failing field is answered with 400 `VALIDATION_ERROR` (`onError` never sees a `ZodError`).
  The services still check the values. `tests/services/admin-order-routes.test.ts` checks the auth and
  error responses. The cancellation and shipment routes still check the session inline.
- The storefront checkout body (`POST /api/orders`) is checked by
  `src/server/orders/schemas/customer-order.schema.ts`: types, lengths (name 100, address
  300, notes 1,000), at most 50 items, and item images limited to http(s) URLs or site
  paths. A failing field is answered with 400 `{ error, code: "VALIDATION_ERROR" }` before
  any database work. Prices, stock and discounts are still decided by the service.
- Admin product writes (`POST /api/admin/products`, `PUT /api/admin/products/[id]`) use
  `src/server/products/schemas/admin-product.schema.ts`: the fields `ProductForm` sends are
  typed and bounded (50 images, 50 categories, 100 sizes or colors). The update writes its
  body with `$set`, so `productUpdateFields()` drops `_id`, `id`, `__v` and `createdAt` and
  refuses keys that start with `# Application Architecture — ANGKON

## 1. Directory & Codebase Layout

```text
src/
├── app/                        # Next.js 16 App Router Routes
│   ├── (storefront)/           # Customer facing pages: /, /products, /cart, /checkout
│   ├── account/                # Customer account pages: orders, tracking, profile
│   ├── admin/                  # Administrative UI: orders, payments, couriers, settings
│   │   ├── orders/             # Order management dashboard, drawer, filters, modals
│   │   ├── payments/           # Financial transactions, attempts, timeline, refunds
│   │   ├── courier/            # Logistics overview, Steadfast balance, presets
│   │   └── settings/           # Policy, courier, payment, and checkout configurations
│   └── api/                    # REST API Endpoints
│       ├── admin/              # Protected admin routes (requireAdminSessionCore)
│       ├── checkout/           # Checkout configuration & initiation
│       ├── cron/               # Scheduled tasks (reconciliation, meta-sync)
│       ├── payment/            # Customer payment callbacks & redirects
│       ├── payments/           # Admin payment actions (reconcile, refund, retry)
│       └── webhooks/           # Gateway & courier webhooks (SSLCOMMERZ, Steadfast)
├── components/                 # Shared UI & layout components
│   ├── admin/                  # Specialized admin components
│   └── ui/                     # Primitives (Radix UI, Tailwind CSS)
├── lib/                        # Client-safe helpers only (safe to import from "use client" files)
│   ├── api/                    # Browser product client (products.service.ts → /api/products)
│   ├── cloudinary/             # Delivery-URL builders (no secrets, no SDK)
│   ├── courier/                # Pure courier tracking labels / URLs
│   ├── meta/                   # Catalog helpers & metric definitions (pure)
│   ├── orders/                 # workflow.ts: order status rules shared by UI and server
│   ├── seo/                    # JSON-LD, category & product SEO
│   ├── storefront/             # Price, HTML, size-chart, category display helpers
│   └── utils.ts, public-env.ts, shipping.ts, payment-methods.ts, ...
├── models/                     # Mongoose schemas (Order, PaymentAttempt, Shipment, ...)
├── server/                     # Server-only business logic (never imported by client code)
│   ├── auth/                   # Sessions, admin auth, account validation
│   ├── catalog/                # Catalog version stamp & storefront revalidation
│   ├── categories/, products/  # Admin CRUD services + cached storefront queries
│   ├── courier/                # core/, providers/ (Steadfast, Pathao, ...), mock/
│   ├── db/                     # MongoDB connection (mongodb.ts) & DNS fallback
│   ├── email/                  # Email templates, outbox, account & invoice emails
│   ├── env/                    # NODE_ENV resolver, Zod schema, typed config
│   ├── http/                   # Route wrappers (with-admin-route, with-webhook-route, ...)
│   ├── integrations/           # Cloudinary, Resend, WhatsApp adapters
│   ├── jobs/                   # Background workers (courier sync, Meta queue, email outbox)
│   ├── meta/                   # capi/, catalog/, domain/, graph/, marketing/, pixel/
│   ├── orders/                 # services/, schemas/, invoice/ (order workflow rules: lib/orders)
│   ├── payments/               # domain/, services/, repositories/, providers/, tokens/,
│   │                           #   reconciliation/, jobs/, utils/
│   ├── security/               # Rate limit, CSRF, idempotency, token encryption
│   └── users/                  # Administrator accounts: schemas/, services/
└── types/                      # Shared TypeScript interfaces
```

**Import rules**
- `src/server/**` is server-only. Client components (`"use client"`) must not import it.
- `src/lib/**` must stay client-safe: no database, no secrets, no Node-only APIs.
  ESLint enforces this: `src/components`, `src/hooks`, `src/store` and `src/lib` may only
  import **types** from `src/server`. Shared pure logic (like the order workflow) lives in `src/lib`.
  There are no exceptions: Server Components read products through `src/server/products/storefront.ts`,
  browser code through `src/lib/api/products.service.ts` (which only calls `/api/products`).
- A domain folder under `src/server` uses the same sub-folders where needed:
  `domain/` (pure rules and state machines), `services/` (use cases), `repositories/`
  (database access), `providers/` (external APIs), `schemas/` (validation), `jobs/`,
  `utils/`, with an `index.ts` barrel.
- API routes stay thin: check the session, read the request, call a service, return its
  result. A service returns `{ status, data }` (`src/server/orders/services/service-result.ts`)
  and never touches `NextRequest`; the route passes the actor's user, tenant, IP and user agent.
  Example: `src/app/api/admin/orders/[id]/route.ts` →
  `src/server/orders/services/admin-order-update.service.ts`. All `/api/admin/orders/**`
  and `/api/admin/categories/**` routes follow this pattern (categories:
  `src/server/categories/services/category.service.ts` and `category-admin.service.ts`).
  The `/api/admin/users/**` routes call `src/server/users/services/admin-user.service.ts`,
  which throws `Errors.*` (409, 404, 400) for `withAdminRoute` to map to JSON instead of
  returning a `ServiceResult`; rate limiting and body parsing stay in the routes.
  A service returns the shared `ServiceResult` from `src/server/http/service-result.ts`.
  Many routes in other domains still query models directly and are being moved the same way.
- Admin routes are wrapped in `withAdminRoute` (`src/server/http/with-admin-route.ts`). It
  runs `requireAdminSessionCore` (401 / 403 exactly as that function returns them),
  connects to the database and passes `{ user, tenantId, params, ... }` to the handler.
  A route that must keep an older error body passes
  `onError: plainErrorResponse(logLabel, message, { status })`; otherwise unexpected errors
  go through `mapErrorToResponse` (`{ error, code, requestId }`).
- Request bodies of the admin order write routes are described by Zod schemas in
  `src/server/orders/schemas/admin-order-bodies.schema.ts` and read with
  `readAdminOrderBody`. They accept what the routes accepted before, except three
  approved rules: `customerAgreed`, `forceCourierOverride` and `confirmOfflineCollection`
  must be real booleans, and a manual payment `amount` must be a number or a string. A
  failing field is answered with 400 `VALIDATION_ERROR` (`onError` never sees a `ZodError`).
  The services still check the values. `tests/services/admin-order-routes.test.ts` checks the auth and
  error responses. The cancellation and shipment routes still check the session inline.
- The storefront checkout body (`POST /api/orders`) is checked by
  `src/server/orders/schemas/customer-order.schema.ts`: types, lengths (name 100, address
  300, notes 1,000), at most 50 items, and item images limited to http(s) URLs or site
  paths. A failing field is answered with 400 `{ error, code: "VALIDATION_ERROR" }` before
 or contain a dot. Failures are 400 `VALIDATION_ERROR`;
  invalid JSON is 400 `INVALID_JSON`. The account address routes already check every field
  in `validateAccountAddressInput` and were left as they are.

---

## 2. Request Lifecycle & Routing Architecture

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Customer
    participant App as Next.js App Router
    participant Svc as Server Service Layer
    participant DB as MongoDB Atlas
    participant Gateway as External Provider

    Customer->>App: POST /api/orders (Checkout)
    App->>Svc: computeOrderFinancials() & reserveStock()
    Svc->>DB: Order.create() + PaymentAttempt.create()
    App-->>Customer: Order Created + Redirect URL

    Customer->>Gateway: Enters Payment Details
    Gateway->>App: POST /api/payment/sslcommerz/ipn (Server IPN)
    App->>Svc: processPaymentIpn()
    Svc->>Gateway: Server-to-Server Validation (validationserverAPI)
    Gateway-->>Svc: VALIDATED (status: VALID)
    Svc->>DB: finalizePayment() + commitStockForOrder()
    App-->>Gateway: HTTP 200 OK (IPN Acknowledged)
```

---

## 3. Separation of Concerns & Service Layer Boundaries

1. **API Handlers (`src/app/api/**`):**
   - Strictly responsible for HTTP request parsing, rate limiting, authentication extraction, parameter validation, and formatting responses.
   - Delegates business logic to `src/server/**`.

2. **Domain Services (`src/server/**`):**
   - Pure, framework-agnostic business logic.
   - Contains business rules: financial formulas, courier eligibility, state machine transitions, and stock management.

3. **Data Access Layer (`src/models/**`):**
   - Mongoose schemas with indexed fields and schema invariants.
   - Repositories under `src/server/payments/repositories/` encapsulate database operations.
