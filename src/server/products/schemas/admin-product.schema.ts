import { z } from "zod";

/**
 * Bodies of the admin product writes (audit H-7):
 * POST /api/admin/products and PUT /api/admin/products/[id].
 *
 * The fields `ProductForm` sends are typed and bounded; other keys are kept,
 * as before, because older products carry WooCommerce fields the form round
 * trips. The update route writes the body with `$set`, so
 * `productUpdateFields()` also drops keys an update must never change and
 * refuses operator or dotted keys.
 */

const text = (name: string, max: number) =>
  z.string({ error: `${name} must be text.` }).max(max, `${name} must be at most ${max} characters.`);

/** A price or quantity as a number or a numeric-looking string ("" allowed). */
const priceLike = (name: string) =>
  z
    .union([z.number(), z.string().trim().max(20)], { error: `${name} must be a number.` })
    .nullish();

const imageSchema = z.union(
  [
    text("Image URL", 2000),
    z.looseObject({
      src: text("Image URL", 2000),
      alt: text("Image alt text", 500).nullish(),
    }),
  ],
  { error: "Each image must be a URL or { src, alt }." }
);

const optionList = (name: string) =>
  z
    .array(z.union([z.string().max(100), z.number()]), { error: `${name} must be a list.` })
    .max(100, `${name} can have at most 100 entries.`);

export const adminProductFieldsSchema = z.looseObject({
  name: text("Product name", 300).trim().min(1, "Product name is required.").optional(),
  slug: text("Slug", 200).optional(),
  sku: text("SKU", 100).nullish(),
  short_description: text("Short description", 20_000).nullish(),
  description: text("Description", 200_000).nullish(),
  regular_price: priceLike("Regular price"),
  sale_price: priceLike("Sale price"),
  buy_price: priceLike("Buy price"),
  price: priceLike("Price"),
  stock_status: text("Stock status", 30).nullish(),
  manage_stock: z.boolean({ error: "manage_stock must be true or false." }).nullish(),
  stock_quantity: priceLike("Stock quantity"),
  images: z.array(imageSchema, { error: "Images must be a list." }).max(50, "A product can have at most 50 images.").optional(),
  categories: z.array(z.unknown(), { error: "Categories must be a list." }).max(50, "A product can have at most 50 categories.").optional(),
  sizes: optionList("Sizes").optional(),
  colors: optionList("Colors").optional(),
  attributes: z.array(z.looseObject({}), { error: "Attributes must be a list." }).max(30, "A product can have at most 30 attributes.").optional(),
  meta_data: z
    .array(z.looseObject({ key: text("Meta key", 200) }), { error: "meta_data must be a list." })
    .max(100, "A product can have at most 100 meta entries.")
    .optional(),
});

/** POST /api/admin/products: the same fields, and a name is required. */
export const createAdminProductSchema = adminProductFieldsSchema.extend({
  name: text("Product name", 300).trim().min(1, "Product name is required."),
});

/** Keys an update never writes: identity and bookkeeping. */
const PROTECTED_KEYS = new Set(["_id", "id", "__v", "createdAt"]);

/**
 * PUT /api/admin/products/[id]: checks the body and returns what may be
 * passed to `$set`. Throws a `ZodError` (400 VALIDATION_ERROR) for a bad field
 * or a key that starts with `$` or contains a dot.
 */
export function productUpdateFields(body: unknown): Record<string, unknown> {
  const parsed = adminProductFieldsSchema
    .superRefine((value, ctx) => {
      for (const key of Object.keys(value)) {
        if (key.startsWith("$") || key.includes(".")) {
          ctx.addIssue({ code: "custom", path: [key], message: `Field "${key}" is not allowed.` });
        }
      }
    })
    .parse(body);
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!PROTECTED_KEYS.has(key)) fields[key] = value;
  }
  return fields;
}
