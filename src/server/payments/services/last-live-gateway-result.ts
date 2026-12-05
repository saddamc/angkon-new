import type { Types } from "mongoose";
import { connectToDatabase } from "@/server/db/mongodb";
import { PaymentAttempt } from "@/models/PaymentAttempt";
import { PaymentEvent } from "@/models/PaymentEvent";
import type { LastLiveGatewayResult } from "../utils/describe-gateway-status";

/**
 * Whether SSLCOMMERZ accepted or refused the most recent live payment session.
 * Read-only. Returns null when no live payment has been tried or the database
 * cannot be read.
 */
export async function getLastLiveGatewayResult(): Promise<LastLiveGatewayResult | null> {
  try {
    await connectToDatabase();
    const attempt = await PaymentAttempt.findOne({ environment: "live" })
      .sort({ createdAt: -1 })
      .select({ _id: 1, createdAt: 1 })
      .lean<{ _id: Types.ObjectId; createdAt: Date }>();
    if (!attempt) return null;

    const event = await PaymentEvent.findOne({
      attemptId: attempt._id,
      eventType: { $in: ["gateway_session_created", "gateway_session_failed"] },
    })
      .sort({ timestamp: -1 })
      .select({ eventType: 1, metadata: 1, timestamp: 1 })
      .lean<{ eventType: string; metadata?: Record<string, unknown>; timestamp?: Date }>();
    if (!event) return null;

    const at = (event.timestamp ?? attempt.createdAt).toISOString();
    if (event.eventType === "gateway_session_created") return { ok: true, at };
    const reason = event.metadata?.rejectionReason ?? event.metadata?.error;
    return { ok: false, at, reason: typeof reason === "string" ? reason.slice(0, 160) : undefined };
  } catch {
    return null;
  }
}
