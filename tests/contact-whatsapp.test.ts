import test from "node:test";
import assert from "node:assert/strict";
import { buildContactWhatsAppUrl, SHOP_WHATSAPP_NUMBER } from "../src/lib/contact-whatsapp.ts";

function textOf(url: string): string {
  const parsed = new URL(url);
  assert.equal(parsed.origin + parsed.pathname, `https://wa.me/${SHOP_WHATSAPP_NUMBER}`);
  return parsed.searchParams.get("text") ?? "";
}

test("contact form opens WhatsApp with name, phone, email and message", () => {
  const text = textOf(
    buildContactWhatsAppUrl({ name: " Rina ", phone: "01700000000", email: "r@example.com", message: " Size M? " }),
  );
  assert.match(text, /Name: Rina\n/);
  assert.match(text, /Phone: 01700000000\n/);
  assert.match(text, /Email: r@example.com\n/);
  assert.ok(text.endsWith("\nSize M?"));
});

test("email line is left out when the visitor gives no email", () => {
  const text = textOf(buildContactWhatsAppUrl({ name: "A", phone: "1", email: "  ", message: "Hi" }));
  assert.doesNotMatch(text, /Email:/);
});

test("special characters are encoded so the link cannot break", () => {
  const url = buildContactWhatsAppUrl({ name: "A&B", phone: "+880 1", message: "50% off? #1" });
  assert.doesNotMatch(url.split("?text=")[1], /[&# ]/);
  assert.match(textOf(url), /Name: A&B/);
});
