# Steadfast Courier Integration Guide — ANGKON

## 1. Overview
ANGKON integrates with **Steadfast Courier** for automated logistics, parcel pickup scheduling, cash-on-delivery collection, and real-time package tracking across Bangladesh.

---

## 2. Operating Modes

ANGKON strictly separates Steadfast operations into two modes:

| Feature | Mode 1: Mock / Development | Mode 2: Live Production |
|---|---|---|
| **Environment Flag** | Default / `COURIER_MODE=mock` | `COURIER_MODE=live` + `STEADFAST_LIVE_BOOKING_ENABLED=true` |
| **Network Traffic** | Zero external HTTP requests | Direct calls to Steadfast API |
| **Consignment IDs** | Prefixed `MOCK-CID-...` | Official Steadfast numerical IDs |
| **Tracking Codes** | Prefixed `MOCK-TRK-...` | Official Steadfast tracking codes |
| **Balance Display** | ৳50,000 tagged `[MOCK]` (Amber) | Real merchant ledger balance (Emerald) |
| **Test Order Guard** | Allows test bookings | Rejects test orders with `HTTP 400` |
| **Admin Authorization** | Standard admin click | Requires explicit confirmation checkbox |

---

## 3. Official API Endpoints

```text
Base URL (Production): https://portal.packzy.com/api/v1
```

* `POST /create_order`: Creates a single delivery consignment.
* `POST /create_order/bulk-order`: Bulk dispatch up to 500 parcels per call.
* `GET /status_by_cid/{consignment_id}`: Real-time parcel status lookup by consignment ID.
* `GET /status_by_trackingcode/{tracking_code}`: Real-time parcel status lookup by tracking code.
* `GET /status_with_return_status_by_cid/{consignment_id}`: How far the return of a cancelled parcel has got.
* `GET /trackings_by_invoice/{invoice}`: Every step of a parcel. The only sign that it is on the road.
* `GET /parcel_states/in_review`: New parcels with invoice, consignment ID and COD (used to find a lost booking).

Things to know:
* An invoice Steadfast does not know answers **401** (seen on the real API, 2026-12-31), and ten 401s
  in five minutes lock the account for an hour. Never look up an invoice that may not exist.
  `/status_by_invoice` is not used: it returns no consignment ID.
* Steadfast refuses an invoice it has already seen, so booking again after a timeout is safe. The
  first booking uses the order number; after a cancelled parcel the next one uses `<order>-R2`,
  `-R3` and so on (`Shipment.invoice`).
* If the answer to a booking is lost, the parcel is found by its invoice and linked. If its COD, phone
  or address differs from the order's, it is not linked and the admin gets a message.
* `GET /get_balance`: Read-only merchant ledger balance inquiry.

---

## 4. Required Headers & Authentication

All requests to Steadfast API send:
* `Api-Key`: Merchant API Key (from Steadfast Portal).
* `Secret-Key`: Merchant Secret Key (from Steadfast Portal).
* `Content-Type`: `application/json`.
* `Accept`: `application/json`.

---

## 5. Conditions Before a Parcel Is Sent

A wrong parcel costs a delivery charge and cannot be corrected through the API. So nothing is repaired
or cut silently: the booking stops, nothing reaches Steadfast, and the admin reads what is wrong and
what to do. The server decides (`bookShipment`); the booking window, the bulk window and the order
page ask it first (`bookingCheck` in `GET /api/admin/orders/{id}/shipment`).

| Stops the parcel | Code |
|---|---|
| Name missing, made-up ("Test", "Guest") or over 100 letters | `NAME_*` |
| Phone not an 11-digit BD mobile, or one repeated digit | `PHONE_*` |
| Address missing, made-up, only a city, no city/district, or over 490 letters | `ADDRESS_*`, `CITY_MISSING` |
| No products, or a quantity below 1 | `ITEMS_MISSING`, `ITEM_QUANTITY_INVALID` |
| Total is not products + delivery − discount (1 taka of rounding allowed) | `TOTAL_*` |
| "Paid" with less money received, or "partly paid" with no amount | `PAYMENT_MISMATCH` |
| The customer asked to cancel and nobody answered yet | `CANCELLATION_REQUESTED` |
| The COD differs from the one the admin saw | `COD_CHANGED` |
| The order was edited, paid or cancelled during the booking | `ORDER_CHANGED` |
| Another parcel to the same phone in the last 7 days is still on the way | `SECOND_PARCEL` (the admin can say it is a different order) |

* Rules: `src/server/courier/core/parcel-check.ts` (pure, also used by the screens) and
  `booking-check.ts` (needs the database). Order status, payment and phone confirmation are checked
  before these, in `checkCourierBookingEligibility`.
* The adapter has a last check of its own: an amount that is not a number is refused, never sent as ৳0.
* A lost booking is linked only if COD, phone and address are the same as in the order.
* A refused automatic booking writes the reason on the order (`courierBookingError`).
* Tests: `tests/services/steadfast-booking-guard.test.ts`.
