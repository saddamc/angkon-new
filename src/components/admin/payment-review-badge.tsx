"use client";

import { useEffect, useState } from "react";

/** Live badge for payments awaiting manual review (admin nav). */
export function PaymentReviewBadge() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch("/api/admin/payments/review-count", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && typeof data.count === "number") setCount(data.count);
      } catch {
        /* badge is best-effort */
      }
    };
    void load();
    const timer = setInterval(load, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  if (count <= 0) return null;

  return (
    <span
      className="ml-auto inline-flex min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white"
      title={`${count} payment(s) awaiting manual review`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
