import { isOnlinePaymentMethod } from "@/lib/payment-methods";
import { BUSINESS_IDENTITY } from "./business-identity";

export interface EmailOrderItem {
  productId: number;
  slug?: string;
  name: string;
  price: number;
  quantity: number;
  size?: string;
  image?: string;
}

export interface EmailOrderData {
  orderNumber: string;
  customer: {
    fullName: string;
    email?: string;
    phone: string;
    address: string;
    city?: string;
    district: string;
    postalCode?: string;
  };
  items: EmailOrderItem[];
  subtotal: number;
  shippingFee: number;
  discount?: number;
  promoCode?: string;
  total: number;
  paymentMethod: string;
  notes?: string;
  createdAt?: Date | string;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Only plain http(s) image URLs are allowed in an <img src>; anything else is dropped. */
function safeImageSrc(value: unknown): string {
  const url = String(value ?? "").trim();
  return /^https?:\/\//i.test(url) ? escapeHtml(url) : "";
}

/** A tel: href may only contain digits and a leading plus. */
function safeTel(value: unknown): string {
  return String(value ?? "").replace(/[^\d+]/g, "");
}

function formatPrice(amount: number): string {
  return `৳${Number(amount || 0).toLocaleString("en-BD")}`;
}

export function getCustomerOrderEmailHtml(order: EmailOrderData): string {
  const isInsideDhaka =
    (order.customer.district || "").trim().toLowerCase() === "dhaka" ||
    (order.customer.district || "").trim().toLowerCase() === "dhaka city";
  const deliveryTime = isInsideDhaka ? "24–48 Hours" : "3–5 Business Days";
  const isOnline = isOnlinePaymentMethod(order.paymentMethod);
  const paymentTitle = isOnline ? "Online Payment" : "Cash on Delivery (COD)";
  // An online order is not confirmed until the gateway payment is verified; the
  // paid invoice email confirms it. Never promise dispatch before that.
  const statusBadge = isOnline ? "ORDER RECEIVED · PAYMENT PENDING" : "ORDER CONFIRMED";
  const introText = isOnline
    ? `We have received your order <strong>#${escapeHtml(order.orderNumber)}</strong>. It will be confirmed as soon as your online payment is verified, and we will email your payment receipt and invoice.`
    : `We have received your order <strong>#${escapeHtml(order.orderNumber)}</strong>. Our team is carefully preparing your collection items for dispatch.`;
  const deliveryLabel = isOnline ? "Estimated Delivery (after payment):" : "Estimated Delivery:";

  const itemsHtml = order.items
    .map(
      (item) => `
    <tr>
      <td style="padding: 14px 12px; border-bottom: 1px solid #f0e6dd; vertical-align: middle; width: 64px;">
        ${
          safeImageSrc(item.image)
            ? `<img src="${safeImageSrc(item.image)}" alt="${escapeHtml(item.name)}" width="54" height="72" style="width: 54px; height: 72px; max-width: 54px; max-height: 72px; border-radius: 4px; object-fit: cover; object-position: top; display: block; border: 1px solid #e8dfd6;" />`
            : `<div style="width: 54px; height: 72px; background: #530911; border-radius: 4px; display: inline-block; border: 1px solid #e8dfd6;"></div>`
        }
      </td>
      <td style="padding: 14px 12px; border-bottom: 1px solid #f0e6dd; vertical-align: middle;">
        <div style="font-weight: 600; font-size: 14px; color: #230407; margin-bottom: 3px;">
          ${escapeHtml(item.name)}
        </div>
        ${
          item.size
            ? `<span style="display: inline-block; font-size: 12px; background: #f7ede2; color: #530911; font-weight: 600; padding: 2px 8px; border-radius: 4px; border: 1px solid #e6ccb2;">Size: ${escapeHtml(item.size)}</span>`
            : ""
        }
      </td>
      <td style="padding: 14px 12px; border-bottom: 1px solid #f0e6dd; vertical-align: middle; text-align: center; font-size: 14px; color: #555;">
        ${item.quantity}
      </td>
      <td style="padding: 14px 12px; border-bottom: 1px solid #f0e6dd; vertical-align: middle; text-align: right; font-weight: 600; font-size: 14px; color: #530911;">
        ${formatPrice(item.price * item.quantity)}
      </td>
    </tr>
  `
    )
    .join("");

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${isOnline ? "Order Received" : "Order Confirmation"} - ANGKON</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f7f3ee; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #2d2a26;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f7f3ee; padding: 30px 10px;">
    <tr>
      <td align="center">
        <!-- Main Card Container -->
        <table role="presentation" width="100%" style="max-width: 620px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 20px rgba(64, 6, 4, 0.08); border: 1px solid #ebe2d8;">
          
          <!-- Header Banner -->
          <tr>
            <td style="background-color: #530911; padding: 36px 24px; text-align: center; border-bottom: 3px solid #E1B76F;">
              <h1 style="margin: 0; font-family: Georgia, serif; font-size: 32px; letter-spacing: 5px; color: #E1B76F; font-weight: 700; text-transform: uppercase;">
                ANGKON
              </h1>
              <p style="margin: 6px 0 0; color: #f5eedb; font-size: 11px; letter-spacing: 3px; text-transform: uppercase; opacity: 0.9;">
                The Art of Elegance & Luxury
              </p>
            </td>
          </tr>

          <!-- Thank You Message -->
          <tr>
            <td style="padding: 32px 28px 20px; text-align: center;">
              <div style="display: inline-block; background-color: #fcf6eb; border: 1px solid #E1B76F; border-radius: 20px; padding: 6px 18px; margin-bottom: 16px;">
                <span style="color: #530911; font-size: 13px; font-weight: 600; letter-spacing: 1px;">
                  ${statusBadge}
                </span>
              </div>
              <h2 style="margin: 0 0 10px; font-family: Georgia, serif; font-size: 24px; color: #230407; font-weight: 600;">
                Thank You, ${escapeHtml(order.customer.fullName)}!
              </h2>
              <p style="margin: 0 auto; max-width: 480px; font-size: 14px; line-height: 1.6; color: #5a544d;">
                ${introText}
              </p>
            </td>
          </tr>

          <!-- Order Summary Meta Box -->
          <tr>
            <td style="padding: 0 28px 24px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #fbf9f6; border-radius: 8px; border: 1px solid #ede4db; padding: 16px 20px;">
                <tr>
                  <td style="padding: 6px 0; font-size: 13px; color: #736b63;">Order Reference:</td>
                  <td style="padding: 6px 0; font-size: 13px; font-weight: 700; color: #530911; text-align: right;">${escapeHtml(order.orderNumber)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 13px; color: #736b63;">Payment Mode:</td>
                  <td style="padding: 6px 0; font-size: 13px; font-weight: 600; color: #230407; text-align: right;">${paymentTitle}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 13px; color: #736b63;">${deliveryLabel}</td>
                  <td style="padding: 6px 0; font-size: 13px; font-weight: 600; color: #230407; text-align: right;">${deliveryTime}</td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Items Table -->
          <tr>
            <td style="padding: 0 28px 24px;">
              <h3 style="margin: 0 0 12px; font-size: 15px; font-weight: 700; color: #230407; text-transform: uppercase; letter-spacing: 1px; border-bottom: 2px solid #530911; padding-bottom: 6px;">
                Order Items (${order.items.length})
              </h3>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse: collapse;">
                <thead>
                  <tr style="background-color: #f8f4ee; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; color: #736b63;">
                    <th style="padding: 8px 12px; text-align: left;" colspan="2">Product</th>
                    <th style="padding: 8px 12px; text-align: center;">Qty</th>
                    <th style="padding: 8px 12px; text-align: right;">Price</th>
                  </tr>
                </thead>
                <tbody>
                  ${itemsHtml}
                </tbody>
              </table>
            </td>
          </tr>

          <!-- Financial Calculation Breakdown -->
          <tr>
            <td style="padding: 0 28px 28px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-top: 1px solid #ede4db; padding-top: 14px;">
                <tr>
                  <td style="padding: 4px 0; font-size: 14px; color: #666;">Subtotal:</td>
                  <td style="padding: 4px 0; font-size: 14px; font-weight: 600; color: #230407; text-align: right;">${formatPrice(order.subtotal)}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 0; font-size: 14px; color: #666;">Delivery Fee (${escapeHtml(order.customer.district)}):</td>
                  <td style="padding: 4px 0; font-size: 14px; font-weight: 600; color: #230407; text-align: right;">${order.shippingFee === 0 ? "Free" : formatPrice(order.shippingFee)}</td>
                </tr>
                ${
                  order.discount && order.discount > 0
                    ? `<tr>
                  <td style="padding: 4px 0; font-size: 14px; color: #27ae60;">Discount ${order.promoCode ? `(${escapeHtml(order.promoCode)})` : ""}:</td>
                  <td style="padding: 4px 0; font-size: 14px; font-weight: 700; color: #27ae60; text-align: right;">-${formatPrice(order.discount)}</td>
                </tr>`
                    : ""
                }
                <tr>
                  <td style="padding: 12px 0 0; font-size: 16px; font-weight: 700; color: #530911;">Total Amount:</td>
                  <td style="padding: 12px 0 0; font-size: 18px; font-weight: 800; color: #530911; text-align: right;">${formatPrice(order.total)}</td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Shipping Details Section -->
          <tr>
            <td style="background-color: #fbf9f6; padding: 24px 28px; border-top: 1px solid #ebe2d8;">
              <h4 style="margin: 0 0 10px; font-size: 14px; text-transform: uppercase; letter-spacing: 1px; color: #530911; font-weight: 700;">
                Delivery Destination
              </h4>
              <p style="margin: 0 0 4px; font-size: 14px; font-weight: 600; color: #230407;">${escapeHtml(order.customer.fullName)}</p>
              <p style="margin: 0 0 4px; font-size: 13px; color: #5a544d;">Phone: <strong>${escapeHtml(order.customer.phone)}</strong></p>
              <p style="margin: 0 0 4px; font-size: 13px; color: #5a544d;">Address: ${escapeHtml(order.customer.address)}, ${escapeHtml(order.customer.district)} ${order.customer.postalCode ? `(${escapeHtml(order.customer.postalCode)})` : ""}</p>
              ${
                order.notes
                  ? `<p style="margin: 8px 0 0; font-size: 13px; color: #6f665d; font-style: italic;">Customer Note: "${escapeHtml(order.notes)}"</p>`
                  : ""
              }
            </td>
          </tr>

          <!-- Support & Assistance -->
          <tr>
            <td style="padding: 24px 28px; text-align: center; border-top: 1px solid #ebe2d8;">
              <p style="margin: 0 0 10px; font-size: 13px; color: #666;">
                Need help or have questions regarding your order?
              </p>
              <a href="${BUSINESS_IDENTITY.whatsappUrl}" target="_blank" style="display: inline-block; background-color: #530911; color: #E1B76F; text-decoration: none; font-size: 13px; font-weight: 600; padding: 11px 24px; border-radius: 6px; letter-spacing: 0.5px; border: 1px solid #E1B76F;">
                💬 Contact WhatsApp Support (${BUSINESS_IDENTITY.phone})
              </a>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #530911; border-top: 2px solid #E1B76F; padding: 26px 20px; text-align: center; color: #f5eedb;">
              <p style="margin: 0 0 8px; font-family: Georgia, serif; font-size: 16px; letter-spacing: 3px; text-transform: uppercase; color: #E1B76F; font-weight: 700;">
                ANGKON
              </p>
              <p style="margin: 0 0 4px; font-size: 13px; color: #f5eedb; line-height: 1.5;">
                Showroom: ${BUSINESS_IDENTITY.showroomAddress}
              </p>
              <p style="margin: 0 0 4px; font-size: 13px; color: #f5eedb; line-height: 1.5;">
                Registered Office: ${BUSINESS_IDENTITY.registeredAddress}
              </p>
              <p style="margin: 0 0 14px; font-size: 13px; color: #f5eedb; line-height: 1.5;">
                Trade License No: ${BUSINESS_IDENTITY.tradeLicenseNo}
              </p>
              <div style="font-size: 13px;">
                <a href="https://www.facebook.com/angkon.oficiall" target="_blank" style="color: #E1B76F; text-decoration: none; margin: 0 10px; font-weight: 600;">Facebook</a> •
                <a href="https://www.instagram.com/angkon.officialll" target="_blank" style="color: #E1B76F; text-decoration: none; margin: 0 10px; font-weight: 600;">Instagram</a> •
                <a href="https://www.tiktok.com/@angkon.official" target="_blank" style="color: #E1B76F; text-decoration: none; margin: 0 10px; font-weight: 600;">TikTok</a>
              </div>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();
}

export function getAdminOrderEmailHtml(
  order: EmailOrderData,
  options: { adminOrderUrl?: string | null } = {}
): string {
  const isOnline = isOnlinePaymentMethod(order.paymentMethod);
  const adminOrderUrl = safeImageSrc(options.adminOrderUrl);
  const summaryRow = (label: string, value: string, strong = false) => `
          <tr>
            <td style="padding: ${strong ? "8px 0 0" : "3px 0"}; font-size: ${strong ? "16px" : "14px"}; ${strong ? "font-weight: 800; color: #530911; border-top: 1px solid #ddd;" : "color: #444;"}">${label}</td>
            <td style="padding: ${strong ? "8px 0 0" : "3px 0"}; font-size: ${strong ? "16px" : "14px"}; text-align: right; font-weight: ${strong ? "800" : "700"}; ${strong ? "color: #530911; border-top: 1px solid #ddd;" : "color: #222;"}">${value}</td>
          </tr>`;
  const itemsRows = order.items
    .map(
      (item) => `
    <tr>
      <td style="padding: 10px; border-bottom: 1px solid #ddd; vertical-align: middle;">
        <table role="presentation" cellspacing="0" cellpadding="0" style="border: 0;">
          <tr>
            ${
              safeImageSrc(item.image)
                ? `<td style="padding-right: 10px; vertical-align: middle;"><img src="${safeImageSrc(item.image)}" alt="${escapeHtml(item.name)}" width="42" height="56" style="width: 42px; height: 56px; max-width: 42px; max-height: 56px; border-radius: 4px; object-fit: cover; object-position: top; display: block; border: 1px solid #ddd;" /></td>`
                : ""
            }
            <td style="vertical-align: middle;">
              <span style="font-weight: 600; font-size: 13px; color: #222;">${escapeHtml(item.name)}</span>
            </td>
          </tr>
        </table>
      </td>
      <td style="padding: 10px; border-bottom: 1px solid #ddd; text-align: center; vertical-align: middle;">${escapeHtml(item.size || "Standard")}</td>
      <td style="padding: 10px; border-bottom: 1px solid #ddd; text-align: center; font-weight: 700; vertical-align: middle;">${item.quantity}</td>
      <td style="padding: 10px; border-bottom: 1px solid #ddd; text-align: right; vertical-align: middle;">${formatPrice(item.price * item.quantity)}</td>
    </tr>
  `
    )
    .join("");

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>New Order Alert - ANGKON Admin</title>
</head>
<body style="margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f4f6f8; padding: 16px 10px; color: #222;">
  <div style="max-width: 600px; margin: 0 auto; background: #fff; border-radius: 8px; border: 1px solid #e1e4e8; overflow: hidden;">
    
    <div style="background: #530911; color: #E1B76F; padding: 20px 24px;">
      <h2 style="margin: 0; font-size: 19px; font-weight: 700; letter-spacing: 0.5px; line-height: 1.35;">🚨 NEW ORDER RECEIVED: #${escapeHtml(order.orderNumber)}</h2>
      <p style="margin: 4px 0 0; font-size: 14px; color: #fff;">Total: ${formatPrice(order.total)} | Mode: ${escapeHtml(order.paymentMethod.toUpperCase())}</p>
    </div>
    ${
      isOnline
        ? `<div style="background: #fff7e6; border-bottom: 1px solid #f3d9a4; padding: 12px 24px; font-size: 14px; color: #8a5300; font-weight: 600;">⏳ Online payment not verified yet. Do not pack or book a courier until the "Payment Received" email arrives.</div>`
        : ""
    }

    <div style="padding: 24px;">
      
      <!-- Customer Card -->
      <div style="background: #fbfbfc; border: 1px solid #e8ebef; border-radius: 6px; padding: 16px; margin-bottom: 20px;">
        <h4 style="margin: 0 0 10px; color: #530911; font-size: 14px; text-transform: uppercase;">Customer Details</h4>
        <p style="margin: 0 0 4px; font-size: 14px;"><strong>Name:</strong> ${escapeHtml(order.customer.fullName)}</p>
        <p style="margin: 0 0 4px; font-size: 14px;"><strong>Phone:</strong> <a href="tel:${safeTel(order.customer.phone)}" style="color: #530911; font-weight: 700;">${escapeHtml(order.customer.phone)}</a></p>
        <p style="margin: 0 0 4px; font-size: 14px;"><strong>Email:</strong> ${escapeHtml(order.customer.email || "Not provided")}</p>
        <p style="margin: 0 0 4px; font-size: 14px;"><strong>District:</strong> ${escapeHtml(order.customer.district)}</p>
        <p style="margin: 0; font-size: 14px;"><strong>Address:</strong> ${escapeHtml(order.customer.address)} ${order.customer.postalCode ? `(${escapeHtml(order.customer.postalCode)})` : ""}</p>
        ${
          order.notes
            ? `<p style="margin: 8px 0 0; padding-top: 8px; border-top: 1px dashed #ccc; font-size: 13px; color: #b45309;"><strong>Note:</strong> ${escapeHtml(order.notes)}</p>`
            : ""
        }
      </div>

      <!-- Packing Items List -->
      <h4 style="margin: 0 0 10px; color: #111; font-size: 14px; text-transform: uppercase;">${isOnline ? "Ordered Items" : "Items to Pack"} (${order.items.length})</h4>
      <table width="100%" cellspacing="0" cellpadding="0" style="border-collapse: collapse; margin-bottom: 20px; font-size: 13px;">
        <thead>
          <tr style="background: #f0f2f5; color: #555;">
            <th style="padding: 8px 10px; text-align: left;">Product</th>
            <th style="padding: 8px 10px; text-align: center;">Size</th>
            <th style="padding: 8px 10px; text-align: center;">Qty</th>
            <th style="padding: 8px 10px; text-align: right;">Total</th>
          </tr>
        </thead>
        <tbody>
          ${itemsRows}
        </tbody>
      </table>

      <!-- Summary -->
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-top: 2px solid #eee; padding-top: 10px;">
        ${summaryRow("Subtotal:", formatPrice(order.subtotal))}
        ${summaryRow("Shipping Fee:", order.shippingFee === 0 ? "Free" : formatPrice(order.shippingFee))}
        ${order.discount && order.discount > 0 ? summaryRow(`Discount${order.promoCode ? ` (${escapeHtml(order.promoCode)})` : ""}:`, `-${formatPrice(order.discount)}`) : ""}
        ${summaryRow(isOnline ? "Total (online, awaiting payment):" : "Total To Collect:", formatPrice(order.total), true)}
      </table>
      ${
        adminOrderUrl
          ? `<div style="text-align: center; margin-top: 22px;"><a href="${adminOrderUrl}" target="_blank" style="display: inline-block; background: #530911; color: #E1B76F; text-decoration: none; font-size: 14px; font-weight: 700; padding: 12px 26px; border-radius: 8px; border: 1px solid #E1B76F;">Open Order in Admin</a></div>`
          : ""
      }

    </div>

    <div style="background: #f8f9fa; border-top: 1px solid #e1e4e8; padding: 14px; text-align: center; font-size: 12px; color: #777;">
      ANGKON Automated Order Management System
    </div>

  </div>
</body>
</html>
  `.trim();
}

/** Plain-English text for each payment-review reason (admin alert). */
export const PAYMENT_REVIEW_REASONS: Record<string, { label: string; detail: string; action: string }> = {
  paid_on_closed_order: {
    label: "Money received on a closed order",
    detail:
      "SSLCOMMERZ verified this payment, but the order was already cancelled or closed (for example after the grace period).",
    action:
      "Check that the items are still in stock. Then either reopen and confirm the order, or refund the customer.",
  },
  paid_on_terminal_attempt: {
    label: "Money received on a closed payment attempt",
    detail:
      "SSLCOMMERZ verified this payment, but this payment attempt had already been marked failed, cancelled or expired.",
    action: "Check the order and the attempt in Admin → Payments, then confirm the order or refund the customer.",
  },
  reconciliation_escalated: {
    label: "Payment status could not be confirmed",
    detail: "Automatic checks with SSLCOMMERZ did not give a final answer after several tries.",
    action: "Look up the Trx ID in the SSLCOMMERZ merchant panel and settle the payment by hand.",
  },
};

export interface PaymentReviewEmailData {
  order: EmailOrderData & { orderStatus?: string | null; paymentStatus?: string | null };
  reason: string;
  payment?: {
    tranId?: string | null;
    valId?: string | null;
    bankTranId?: string | null;
    amount?: number | null;
  } | null;
  adminOrderUrl?: string | null;
}

export function getPaymentReviewSubject(orderNumber: string, reason: string): string {
  const label = PAYMENT_REVIEW_REASONS[reason]?.label || "Manual review required";
  return `[Action required] Payment review #${orderNumber} - ${label}`;
}

/** Admin-only alert: a payment needs a human decision. Never says "not paid" when money arrived. */
export function getPaymentReviewAdminEmailHtml(data: PaymentReviewEmailData): string {
  const info = PAYMENT_REVIEW_REASONS[data.reason] || {
    label: "Manual review required",
    detail: escapeHtml(data.reason),
    action: "Open the order in Admin and check the payment.",
  };
  const adminOrderUrl = safeImageSrc(data.adminOrderUrl);
  const row = (label: string, value: unknown, mono = false) =>
    value === null || value === undefined || value === ""
      ? ""
      : `<tr>
          <td style="padding: 5px 0; font-size: 14px; color: #555; vertical-align: top; width: 40%;">${label}</td>
          <td style="padding: 5px 0; font-size: 14px; color: #222; font-weight: 700; text-align: right; word-break: break-all;${mono ? " font-family: monospace;" : ""}">${escapeHtml(value)}</td>
        </tr>`;

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Payment Review - ANGKON Admin</title>
</head>
<body style="margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f4f6f8; padding: 16px 10px; color: #222;">
  <div style="max-width: 600px; margin: 0 auto; background: #fff; border-radius: 8px; border: 1px solid #e1e4e8; overflow: hidden;">
    <div style="background: #7f1d1d; color: #fff; padding: 20px 24px;">
      <p style="margin: 0 0 4px; font-size: 13px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; color: #fecaca;">Action required</p>
      <h2 style="margin: 0; font-size: 19px; line-height: 1.35;">${escapeHtml(info.label)}</h2>
      <p style="margin: 6px 0 0; font-size: 14px;">Order #${escapeHtml(data.order.orderNumber)}</p>
    </div>
    <div style="padding: 20px 24px;">
      <p style="margin: 0 0 10px; font-size: 14px; line-height: 1.55;">${escapeHtml(info.detail)}</p>
      <p style="margin: 0 0 18px; padding: 12px 14px; background: #fff7e6; border: 1px solid #f3d9a4; border-radius: 6px; font-size: 14px; line-height: 1.5; color: #7a4a00;"><strong>What to do:</strong> ${escapeHtml(info.action)}</p>

      <h4 style="margin: 0 0 6px; color: #530911; font-size: 14px; text-transform: uppercase;">Payment</h4>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom: 16px;">
        ${row("Amount", typeof data.payment?.amount === "number" ? formatPrice(data.payment.amount) : null)}
        ${row("Payment Ref (Trx ID)", data.payment?.tranId, true)}
        ${row("Validation ID", data.payment?.valId, true)}
        ${row("Bank TXN ID", data.payment?.bankTranId, true)}
      </table>

      <h4 style="margin: 0 0 6px; color: #530911; font-size: 14px; text-transform: uppercase;">Order</h4>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
        ${row("Order total", formatPrice(data.order.total))}
        ${row("Order status", data.order.orderStatus)}
        ${row("Payment status", data.order.paymentStatus)}
        ${row("Customer", data.order.customer.fullName)}
        ${row("Phone", data.order.customer.phone)}
      </table>
      ${
        adminOrderUrl
          ? `<div style="text-align: center; margin-top: 22px;"><a href="${adminOrderUrl}" target="_blank" style="display: inline-block; background: #530911; color: #E1B76F; text-decoration: none; font-size: 14px; font-weight: 700; padding: 12px 26px; border-radius: 8px; border: 1px solid #E1B76F;">Open Order in Admin</a></div>`
          : ""
      }
    </div>
    <div style="background: #f8f9fa; border-top: 1px solid #e1e4e8; padding: 14px; text-align: center; font-size: 12px; color: #777;">
      ANGKON Automated Order Management System
    </div>
  </div>
</body>
</html>
  `.trim();
}
