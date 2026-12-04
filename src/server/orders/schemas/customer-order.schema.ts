import { z } from "zod";

/**
 * Body of POST /api/orders, the storefront checkout (audit H-7).
 *
 * Checks types and lengths before anything is stored. The service still
 * decides prices, stock, shipping and discounts from the database; client
 * values such as `price` and `discount` are accepted only so the current
 * checkout keeps working, and are never used. Limits are wider than the
 * checkout form's own (name 32+32, address 128) so no valid order is refused.
 * Unknown keys are kept, so an older checkout page does not break.
 */

const text = (name: string, max: number) =>
  z
    .string({ error: `${name} must be text.` })
    .trim()
    .max(max, `${name} must be at most ${max} characters.`);

const optionalText = (name: string, max: number) => text(name, max).nullish();

/** A quantity or id may arrive as a number or a numeric string. */
const numberish = (name: string) =>
  z.union([z.number(), z.string().trim().max(20)], { error: `${name} must be a number.` }).nullish();

/** A product image: an http(s) URL or a site path, never javascript:/data: URLs. */
const imageRef = z
  .string({ error: "Item image must be text." })
  .trim()
  .max(2000, "Item image URL is too long.")
  .refine(
    (v) => v === "" || /^https?:\/\//i.test(v) || (v.startsWith("/") && !v.startsWith("//")),
    "Item image must be an http(s) URL or a site path."
  )
  .nullish();

export const customerOrderItemSchema = z.looseObject({
  productId: numberish("Item productId"),
  slug: optionalText("Item slug", 200),
  name: optionalText("Item name", 200),
  size: optionalText("Item size", 60),
  color: optionalText("Item color", 60),
  quantity: numberish("Item quantity"),
  image: imageRef,
  price: z.unknown().optional(), // ignored: the catalog price is used
});

export const customerOrderBodySchema = z.looseObject({
  fullName: text("Name", 100).min(1, "Name is required."),
  email: text("Email", 254),
  phone: text("Phone", 20).regex(/^[0-9+\-\s()]{6,20}$/, "Enter a valid phone number."),
  address: text("Address", 300).min(3, "Address must be at least 3 characters."),
  city: optionalText("City", 80),
  district: optionalText("District", 80),
  postalCode: optionalText("Postal code", 20),
  orderNotes: optionalText("Order notes", 1000),
  paymentMethod: optionalText("Payment method", 40),
  policyAccepted: z.boolean({ error: "policyAccepted must be true or false." }).nullish(),
  policyVersion: optionalText("Policy version", 20),
  promoCode: optionalText("Promo code", 40),
  discount: z.unknown().optional(), // ignored: the server computes the discount
  testEventCode: optionalText("Test event code", 40),
  fbp: optionalText("fbp", 500),
  fbc: optionalText("fbc", 500),
  items: z
    .array(customerOrderItemSchema, { error: "Items must be a list." })
    .min(1, "Add at least one item.")
    .max(50, "An order can have at most 50 different items."),
  productIds: z.unknown().optional(), // ignored
});

export type CustomerOrderBody = z.infer<typeof customerOrderBodySchema>;
