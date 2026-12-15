/**
 * Builds the WhatsApp link the Contact page form opens.
 * Client-safe: no secrets, no database. The number is the public shop
 * hotline also used by the floating WhatsApp button and the footer.
 */
export const SHOP_WHATSAPP_NUMBER = "8801338668899";

export type ContactMessage = {
  name: string;
  phone: string;
  email?: string;
  message: string;
};

export function buildContactWhatsAppUrl(input: ContactMessage): string {
  const lines = [
    "Hello ANGKON, I have a question from your website contact form.",
    "",
    `Name: ${input.name.trim()}`,
    `Phone: ${input.phone.trim()}`,
  ];
  const email = input.email?.trim();
  if (email) lines.push(`Email: ${email}`);
  lines.push("", input.message.trim());
  return `https://wa.me/${SHOP_WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join("\n"))}`;
}
