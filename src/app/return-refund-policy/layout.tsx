import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Return & Refund Policy",
  description: "ANGKON return, exchange, and refund policy for orders in Bangladesh, including how to report a problem with a delivered product.",
  alternates: { canonical: "/return-refund-policy" },
};

export default function ReturnRefundPolicyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
