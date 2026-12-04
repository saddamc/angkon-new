import { NextRequest, NextResponse } from "next/server";
import { checkDualRateLimit, createRateLimitResponse } from "@/server/security/rate-limit";
import { InitiatePaymentService } from "@/server/payments/services/initiate-payment";
import { PaymentError } from "@/server/payments/domain/payment-errors";
import { requireCustomerId, assertOrderOwnership } from "@/server/payments/services/customer-auth";
import { OrderPaymentRepository } from "@/server/payments/repositories/order-payment.repository";
import { getPaymentCallbackBaseUrl } from "@/server/payments/config/sslcommerz";
import { reportError } from "@/server/observability/error-reporter";
import { initiatePaymentBodySchema, readPaymentBody } from "@/server/payments/schemas/payment-bodies.schema";

export async function POST(req: NextRequest) {
  const rateLimitResult = await checkDualRateLimit({
    request: req,
    prefix: "pay_init",
    ipLimit: { limit: 10, windowSeconds: 60 },
  });

  if (!rateLimitResult.allowed) {
    return createRateLimitResponse(rateLimitResult, "Too many payment initiation requests. Please wait.");
  }

  try {
    const parsed = readPaymentBody(initiatePaymentBodySchema, await req.json().catch(() => ({})));
    if (!parsed.ok) return parsed.response;
    const { orderNumber, idempotencyKey } = parsed.data;

    // Money-moving operation: require an authenticated owner.
    const userId = await requireCustomerId(req);
    const order = await OrderPaymentRepository.findByOrderNumber(orderNumber);
    if (!order) {
      return NextResponse.json({ ok: false, error: "Order not found." }, { status: 404 });
    }
    await assertOrderOwnership(order, userId);

    const appBaseUrl = getPaymentCallbackBaseUrl();

    const result = await InitiatePaymentService.initiate({
      orderNumber,
      appBaseUrl,
      idempotencyKey: idempotencyKey || undefined,
    });

    return NextResponse.json({ ok: true, data: result });
  } catch (err: unknown) {
    if (err instanceof PaymentError) {
      return NextResponse.json(
        { ok: false, code: err.code, error: err.message },
        { status: err.statusCode || 400 }
      );
    }

    reportError(err, { area: "payments", action: "initiate" });
    const message = err instanceof Error ? err.message : "Internal payment initiation error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
