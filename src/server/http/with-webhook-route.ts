import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/server/db/mongodb";
import { mapErrorToResponse } from "./api-errors";
import {
  buildErrorRequestContext,
  captureErrorResponse,
  resolveRouteParams,
  type RawRouteContext,
  type WrappedRouteHandler,
} from "./route-helpers";

export interface WebhookRouteContext {
  signature?: string | null;
  params?: Record<string, string | string[]>;
}

export interface WebhookRouteOptions {
  autoConnectDb?: boolean;
  verifySignature?: (request: NextRequest) => boolean | Promise<boolean>;
}

export type WebhookRouteHandler = (
  request: NextRequest,
  context: WebhookRouteContext
) => Promise<NextResponse | Response>;

export function withWebhookRoute(
  handler: WebhookRouteHandler,
  options: WebhookRouteOptions = {}
): WrappedRouteHandler {
  return async (request: NextRequest, rawRouteContext?: RawRouteContext) => {
    const requestMeta = buildErrorRequestContext(request);
    try {
      if (options.verifySignature) {
        const verified = await options.verifySignature(request);
        if (!verified) {
          const denied = NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
          await captureErrorResponse(denied, requestMeta);
          return denied;
        }
      }

      if (options.autoConnectDb !== false) {
        await connectToDatabase();
      }

      const params = await resolveRouteParams(rawRouteContext);

      const context: WebhookRouteContext = {
        signature: request.headers.get("x-signature") || request.headers.get("x-hub-signature-256"),
        params,
      };

      const res = await handler(request, context);
      await captureErrorResponse(res, requestMeta);
      return res;
    } catch (error) {
      return mapErrorToResponse(error, "Webhook processing failed", requestMeta);
    }
  };
}
