"use client";

import type { ReactNode } from "react";

/** Infinite horizontal ticker; pauses on hover, static under reduced motion. */
export function Marquee({
  children,
  className = "",
  duration = 34,
}: {
  children: ReactNode;
  className?: string;
  duration?: number;
}) {
  return (
    <div className={`ag-marquee overflow-hidden ${className}`}>
      <div
        className="ag-marquee-track flex w-max items-center"
        style={{ animationDuration: `${duration}s` }}
      >
        <div className="flex items-center">{children}</div>
        <div className="flex items-center" aria-hidden="true">
          {children}
        </div>
      </div>
    </div>
  );
}
