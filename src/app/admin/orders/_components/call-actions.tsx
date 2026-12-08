"use client";

import { Check, Loader2, Phone, PhoneMissed } from "lucide-react";
import type { WCOrder } from "../_types/orders.types";
import type { AdminOrdersHookReturn } from "../_hooks/use-admin-orders";

interface CallActionsProps {
  order: WCOrder;
  state: AdminOrdersHookReturn;
  /** Smaller buttons for the dense desktop table. */
  compact?: boolean;
}

/**
 * Confirmation-call buttons for an unpaid Cash on Delivery order: dial the
 * customer, then record "Confirmed" (unlocks courier booking and confirms a
 * Pending order) or "No answer" (counts the attempt). To cancel, staff use the
 * existing cancel action.
 */
export function CallActions({ order, state, compact = false }: CallActionsProps) {
  if (!order.needsCall) return null;

  const busy = state.updating === order.id;
  const phone = (order.billing?.phone || "").replace(/[^\d+]/g, "");
  const attempts = order.callConfirmation?.attempts ?? 0;
  const size = compact ? "px-2 py-1 text-[10px]" : "px-2.5 py-1.5 text-[11px]";
  const icon = "h-3 w-3";

  return (
    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      {phone && (
        <a
          href={`tel:${phone}`}
          className={`inline-flex items-center gap-1 rounded-lg border border-purple-200 bg-white font-bold text-purple-700 shadow-2xs transition hover:bg-purple-50 ${size}`}
          title={`Call ${order.billing?.phone}`}
          aria-label={`Call customer ${order.billing?.phone}`}
        >
          <Phone className={icon} />
          <span>Call</span>
        </a>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => void state.handleCallOutcome(order.id, "confirmed")}
        className={`inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 font-bold text-emerald-800 shadow-2xs transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60 ${size}`}
        title="The customer confirmed the order on the phone"
      >
        {busy ? <Loader2 className={`${icon} animate-spin`} /> : <Check className={`${icon} text-emerald-600`} />}
        <span>Confirmed</span>
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => void state.handleCallOutcome(order.id, "no_answer")}
        className={`inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 font-bold text-amber-900 shadow-2xs transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60 ${size}`}
        title={attempts > 0 ? `No answer so far (${attempts} ${attempts === 1 ? "call" : "calls"})` : "The customer did not answer"}
      >
        <PhoneMissed className={icon} />
        <span>No answer{attempts > 0 ? ` (${attempts})` : ""}</span>
      </button>
    </div>
  );
}
