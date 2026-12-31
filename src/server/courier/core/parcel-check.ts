/**
 * What must be right before a parcel is sent to Steadfast.
 *
 * A wrong parcel costs a delivery charge and cannot be edited through the API,
 * so nothing is repaired or cut silently: each problem is returned with what to
 * do about it. The server refuses to book while the list is not empty, and the
 * admin screens show the same list before booking.
 */
import { normalizeBdPhone } from "../providers/steadfast/utils";

/** Limits of Steadfast's create_order. */
export const PARCEL_LIMITS = {
  name: 100,
  address: 490,
  note: 480,
  cod: 1_000_000,
} as const;

export interface ParcelIssue {
  code: string;
  /** Where it is corrected: the recipient form, or the order itself. */
  field: "recipient" | "order";
  message: string;
}

export interface ParcelRecipient {
  fullName?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  district?: string | null;
  postalCode?: string | null;
}

export interface ParcelOrder {
  orderNumber?: string | null;
  customer?: ParcelRecipient | null;
  items?: Array<{ name?: string; price?: number; quantity?: number }> | null;
  discount?: number | null;
  shippingFee?: number | null;
  total?: number | null;
  paidAmount?: number | null;
  paymentStatus?: string | null;
  cancellationRequest?: { status?: string } | null;
}

/** Bangla vowel signs are marks (M), not letters (L). */
const LETTERS = /[\p{L}\p{M}]/gu;
const FAKE_WORDS = new Set(["test", "testing", "asdf", "qwerty", "dummy", "টেস্ট"]);
const FAKE_TEXTS = new Set(["na", "none", "null", "undefined", "unknown", "guest", "abc", "xyz", "xxx", "demo"]);
const COUNTRY_WORDS = ["bangladesh", "bd", "বাংলাদেশ"];

const text = (value: unknown) => String(value ?? "").trim();
const letterCount = (value: string) => (value.match(LETTERS) ?? []).length;
const words = (value: string) => value.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
const taka = (value: number) => `৳${value.toLocaleString("en-US")}`;

function isFakeText(value: string): boolean {
  const parts = words(value);
  return parts.some((word) => FAKE_WORDS.has(word)) || FAKE_TEXTS.has(parts.join(""));
}

/** The one-line address Steadfast receives. */
export function parcelAddress(recipient: ParcelRecipient): string {
  return [recipient.address, recipient.city, recipient.district, recipient.postalCode]
    .map(text)
    .filter(Boolean)
    .join(", ")
    .replace(/\s+/g, " ");
}

export function checkRecipient(recipient: ParcelRecipient): ParcelIssue[] {
  const issues: ParcelIssue[] = [];
  const add = (code: string, message: string) => issues.push({ code, field: "recipient", message });

  const name = text(recipient.fullName);
  if (letterCount(name) < 2) add("NAME_MISSING", "Customer name is missing. Write the customer's name.");
  else if (isFakeText(name)) add("NAME_NOT_REAL", `"${name}" is not a real customer name. Write the customer's name.`);
  else if (name.length > PARCEL_LIMITS.name) {
    add("NAME_TOO_LONG", `Customer name is ${name.length} letters long. Steadfast takes ${PARCEL_LIMITS.name}. Make it shorter.`);
  }

  const phone = normalizeBdPhone(recipient.phone);
  if (!phone) {
    add("PHONE_INVALID", `Phone number "${text(recipient.phone)}" is not correct. It must be 11 digits, like 017XXXXXXXX.`);
  } else if (/^(\d)\1+$/.test(phone.slice(3))) {
    add("PHONE_NOT_REAL", `Phone number ${phone} does not look real. Ask the customer for the right number.`);
  }

  const street = text(recipient.address);
  const city = text(recipient.city);
  const district = text(recipient.district);
  const areaWords = new Set([...words(`${city} ${district}`), ...COUNTRY_WORDS]);
  const streetDetails = words(street).filter((word) => !areaWords.has(word) && !/^\d{4}$/.test(word));
  if (street.length < 5 || letterCount(street) < 3) {
    add("ADDRESS_MISSING", "Address is missing or too short. Write the house, road and area.");
  } else if (isFakeText(street)) {
    add("ADDRESS_NOT_REAL", `"${street}" is not a real address. Write the house, road and area.`);
  } else if ((city || district) && streetDetails.length === 0) {
    add("ADDRESS_ONLY_CITY", `Address says only "${street}". Add the house, road or area so the rider can find it.`);
  }
  if (!city && !district) add("CITY_MISSING", "City or district is missing.");

  const length = parcelAddress(recipient).length;
  if (length > PARCEL_LIMITS.address) {
    add("ADDRESS_TOO_LONG", `Address is ${length} letters long. Steadfast takes ${PARCEL_LIMITS.address}. Make it shorter.`);
  }
  return issues;
}

export function checkParcel(order: ParcelOrder, note = ""): ParcelIssue[] {
  const issues = checkRecipient(order.customer ?? {});
  const add = (code: string, message: string) => issues.push({ code, field: "order", message });

  // Room is left for the "-R2" that a parcel after a cancelled one gets.
  if (!/^[A-Za-z0-9_-]{1,90}$/.test(text(order.orderNumber))) {
    add("INVOICE_INVALID", `Steadfast does not accept order number "${text(order.orderNumber)}".`);
  }
  if (order.cancellationRequest?.status === "requested") {
    add("CANCELLATION_REQUESTED", "The customer asked to cancel this order. Accept or reject the request first.");
  }

  const items = order.items ?? [];
  const badItem = items.find((item) => !(Number(item.quantity) >= 1));
  if (items.length === 0) add("ITEMS_MISSING", "This order has no products.");
  else if (badItem) add("ITEM_QUANTITY_INVALID", `The quantity of "${text(badItem.name)}" is not correct.`);

  const total = Number(order.total);
  if (!Number.isFinite(total) || total < 0) {
    add("TOTAL_INVALID", "The order total is not a correct amount.");
  } else {
    const products = items.reduce((sum, item) => sum + Number(item.price) * Number(item.quantity), 0);
    const expected = Math.max(0, products - (Number(order.discount) || 0)) + (Number(order.shippingFee) || 0);
    // "Not close enough" rather than "too far": a broken price gives NaN.
    if (items.length > 0 && !badItem && !(Math.abs(expected - total) <= 1)) {
      add(
        "TOTAL_MISMATCH",
        `The order total is ${taka(total)}, but products + delivery − discount is ${taka(expected)}. The rider would collect a wrong amount.`
      );
    }
    if (total > PARCEL_LIMITS.cod) add("COD_TOO_HIGH", `Steadfast takes at most ${taka(PARCEL_LIMITS.cod)} per parcel.`);
  }

  const paid = Number(order.paidAmount ?? 0);
  const paymentStatus = text(order.paymentStatus).toLowerCase();
  if (!Number.isFinite(paid) || paid < 0) {
    add("PAYMENT_MISMATCH", "The paid amount is not a correct number. Correct the payment first.");
  } else if (paymentStatus === "paid" && paid > 0 && paid < total - 1) {
    add("PAYMENT_MISMATCH", `The order is marked paid, but only ${taka(paid)} of ${taka(total)} was received. Correct the payment first.`);
  } else if (paymentStatus === "partially_paid" && paid === 0) {
    add("PAYMENT_MISMATCH", "The order is marked partly paid, but no paid amount is recorded. Record the payment first.");
  }

  if (text(note).length > PARCEL_LIMITS.note) {
    add("NOTE_TOO_LONG", `Courier note is ${text(note).length} letters long. Steadfast takes ${PARCEL_LIMITS.note}. Make it shorter.`);
  }
  return issues;
}

/** One message for the admin: "Not sent to Steadfast. 1. … 2. …" */
export function describeIssues(issues: ParcelIssue[]): string {
  const list = issues.length === 1 ? issues[0].message : issues.map((issue, i) => `${i + 1}. ${issue.message}`).join(" ");
  return `Not sent to Steadfast. ${list}`;
}
