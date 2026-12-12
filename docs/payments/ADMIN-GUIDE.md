# Admin Payment Operations Guide

This guide describes how administrators monitor, inspect, and manage payments in the ANGKON Admin Portal.

---

## 1. Accessing Payment Operations

Navigate to:
```
/admin/payments
```
*(Requires administrative authentication).*

### Dashboard KPIs
The top KPI cards provide real-time counts across the database:
- **Total Volume:** Sum of all successfully captured transactions in BDT.
- **Succeeded:** Total confirmed paid transactions.
- **Pending / In-Flight:** Transactions currently at the gateway or awaiting reconciliation.
- **Under Review:** Transactions flagged by the risk engine (`risk_level: "1"`) or with amount discrepancies.
- **Failed / Cancelled:** Unsuccessful or customer-cancelled attempts.

---

## 2. Searching and Filtering

Use the top filter tabs to isolate attempts by status:
- `All`
- `Succeeded`
- `Pending`
- `Review Required`
- `Failed`
- `Cancelled`

The search bar allows querying by:
- Order Number (e.g., `ANG-261120-1001`)
- Transaction ID (`tranId`)
- Validation ID (`valId`)
- Card Brand / Method (e.g., `BKASH`, `VISA`, `MASTERCARD`)

---

## 3. Inspecting a Payment Attempt

Clicking **"Inspect"** opens:
```
/admin/payments/[attemptId]
```

### Components of the Inspection Screen:
1. **Transaction Overview:** Displays expected amount, charged amount, attempt number, validation ID, bank transaction ID, card type, and environment (sandbox vs live).
2. **Customer & Order Panel:** Linked order status, customer name, phone number, customer activity, and reconciliation status.
3. **Gateway Security & Risk:** Risk level badge (Level 0 Safe vs Level 1 High Risk), gateway status, failure reason.
4. **Chronological Audit Timeline:** Step-by-step history of every event emitted for this attempt from the append-only `PaymentEvent` collection (`payment_initiation_started` → `customer_redirected` → `validation_started` → `payment_confirmed`).
5. **Raw Gateway Response:** Full sanitized response received from SSLCOMMERZ during validation (passwords and sensitive CVVs redacted).

---

## 4. Handling High-Risk Payments

When an attempt has status `review_required` (Risk Level 1):
1. Review the customer phone number and shipping address.
2. Confirm the bank card brand and issuing bank.
3. If legitimate, update the order status in `/admin/orders/[orderId]` from `on-hold` to `processing`.
4. If suspected fraud, initiate a refund or mark the order `cancelled`.

## 5. Order Emails

Sent by `src/server/email/email-outbox.service.ts`. The showroom address and phone come from `src/server/email/business-identity.ts`. The registered office and trade license are not printed on emails or the PDF invoice; they stay on the website (About, Contact and Legal pages).

| When | Customer | Admin |
|---|---|---|
| COD order placed | "Order Confirmation" + PDF invoice | "[New Order Alert]" + PDF, "Total To Collect" |
| Online order placed (not paid yet) | "Order Received - Awaiting Payment", no invoice, no dispatch promise | "[New Order Alert] ... - Awaiting Online Payment", warns not to pack or book a courier |
| Online payment verified | "Payment Receipt & Invoice" + PDF | "[Payment Received & Invoice Issued]" + PDF |

The admin alert has an "Open Order in Admin" button (`<site URL>/admin/orders/<orderNumber>`). The paid invoice email stacks into one column on phones. Covered by `tests/order-email-content.test.ts`.

## 6. Unpaid Online Orders (Grace Period)

- When an online payment fails, is cancelled or expires, the order stays **pending** and keeps its stock. Its payment status shows `failed` or `cancelled`. The customer can retry on the same order.
- After `PAYMENT_ORDER_GRACE_MINUTES` (default 60) with no new attempt, `CancelUnpaidOrdersService` cancels the order once and releases the stock. It runs with the payment jobs and, throttled, from the payment status page.
- The job scans open unpaid online orders (up to 500 per run), never COD or paid orders, and skips an order whose newest attempt is still live or closed less than the grace period ago.
- If SSLCOMMERZ later verifies money for an order that was already closed, the order is not settled automatically. Admin gets a "[Action required] Payment review" email and the Payments menu shows a red count badge.

## 7. Marking an Unpaid Online Order Paid by Hand

"Record Offline Payment" for the full balance of an unpaid online order shows a red override box. Tick it, enter the Reference / TXN ID and a reason. The server rejects the request without all three (`OVERRIDE_REQUIRED`) and saves the override in the audit log. COD and part payments need no override.

## 8. Order Number and Payment IDs on Invoices

- **Order No** (`ANG-YYMMDD-NNNN`, e.g. `ANG-261207-0005`): the date plus that day's order count. It is the number customers and staff use.
- **Customer** invoice email, PDF and My Account show only the **Bank Txn ID**, the ID in the customer's bKash / card SMS. If the gateway sent none, they show the Payment Ref (Trx ID) instead.
- **Admin** copies and admin PDF downloads show every ID: **Payment Ref (Trx ID)** (`ORDER-P1`, the ID SSLCOMMERZ support asks for), **Validation ID** and **Bank Txn ID**.
- Orders paid before the `-P1` format (for example `ANG-261207-0005`) have Trx ID = order number. That is expected.
- The rule lives in `src/lib/payment-reference-display.ts`.
