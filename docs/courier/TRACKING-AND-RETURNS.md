# Tracking & Returns Operations — ANGKON

## 1. Package Tracking Mechanisms

ANGKON provides 3 complementary tracking methods:

1. **Customer Public Tracking:**
   * Direct tracking URL: `https://steadfast.com.bd/t/<TRACKING_CODE>`.
   * Integrated customer order tracking page: `/account/orders/[orderId]`.

2. **Admin Real-Time Polling:**
   * Inside **Admin → Orders → Order Drawer**:
     - Displays live courier events history.
     - Includes a **"Refresh Tracking"** button that immediately queries Steadfast `/status_by_cid/{id}`.

3. **Automated Webhook Synchronization:**
   * Endpoint: `POST /api/webhooks/steadfast`.
   * Receives real-time parcel state updates from Steadfast delivery riders.
   * Signature verified via `STEADFAST_WEBHOOK_SECRET`.
   * The status in the body is applied as unverified (it cannot revive a cancelled shipment).
   * `delivered`, `partial_delivered`, `cancelled`, `pending`, `unknown` and returns are never taken
     from the body: they move money or stock, or do not say where the parcel is. Events without a
     status (`tracking_update`) only start the re-check. The webhook answers `{ deferred: true }` and a
     background re-check applies them once the Steadfast API confirms them. The re-check uses the
     shipment's own mode (live or mock), like the courier-sync cron.
   * Every status change is a compare-and-set on the previous status
     (`applyCourierStatus` in `src/server/courier/core/sync.ts`). When the webhook, its re-check
     and the cron handle one shipment at once, only one applies the transition and its order and
     stock effects; the others return `concurrent_update`.
   * Tests: `tests/services/courier-status-sync.test.ts`, `tests/services/steadfast-live-flow.test.ts`.

---

## 2. How Steadfast Statuses Are Read

| Steadfast says | Shipment | Order |
| :--- | :--- | :--- |
| `in_review` | `in_review` | Ready to Ship |
| `pending`, no hub or rider in the history | `pickup_pending` | Ready to Ship |
| `pending`, a hub or rider has it | `in_transit` | Shipped |
| `hold`, `exceptional`, `cancelled_approval_pending` | `delivery_failed` | unchanged |
| `delivered_approval_pending`, `partial_delivered_approval_pending` | `out_for_delivery` | Shipped, not paid |
| `delivered` | `delivered` | Delivered, COD paid |
| `partial_delivered` | `partial_delivered` | Delivered. COD is recorded only when the webhook gives the amount; otherwise the admin enters it |
| `cancelled` before pickup | `cancelled` | unchanged, can be booked again |
| `cancelled` after pickup | `return_initiated` | Returned |
| `cancelled_return_received` | `returned` | Returned |

---

## 3. Parcel Return Workflow

When a delivery cannot be completed (e.g. customer unavailable or refuses delivery):

```mermaid
flowchart TD
    Failed["Delivery Attempt Failed"] --> RiderUpdate["Steadfast Marks Return Initiated"]
    RiderUpdate --> Webhook["POST /api/webhooks/steadfast"]
    Webhook --> OrderUpdate["Update order.shipmentStatus = 'return_initiated'"]
    OrderUpdate --> Hub["Parcel Returns to Merchant Hub"]
    Hub --> Received["Merchant Scans Parcel as Returned"]
    Received --> StockRestored["releaseStockForOrder() Restores Inventory"]
    StockRestored --> FinalOrder["Update order.orderStatus = 'returned'"]
```

---

## 4. Cancellation Policy

* **Before Pickup (`created` / `pending` / `in_review`):**
  - Admin clicks **"Cancel Consignment"** in the Shipment tab.
  - Providers **with** a cancellation API are called directly; a failed API call
    leaves the consignment active locally.
  - **Steadfast has no public cancellation API.** The admin cancels the parcel in
    the Steadfast portal, then clicks **"Mark cancelled (portal)"** and confirms.
    The local status is never changed without that confirmation.
  - The order itself cannot be cancelled while any consignment is active — cancel
    the consignment first, then cancel the order.
  - Reopening a cancelled order clears the order's courier summary but keeps the
    shipment history. Booking again creates a new consignment (the old one cannot
    be reactivated) and requires explicit confirmation.
* **After Pickup (`picked_up` / `in_transit`):**
  - Courier cancellation is locked via API.
  - Admin initiates Return to Merchant (RTM) through hub support with the Consignment ID.
