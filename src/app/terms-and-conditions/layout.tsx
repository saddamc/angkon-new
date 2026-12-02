import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms & Conditions",
  description: "ANGKON terms and conditions for orders, payments, delivery, returns, and customer support in Bangladesh.",
  alternates: { canonical: "/terms-and-conditions" },
};

export default function TermsAndConditionsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
