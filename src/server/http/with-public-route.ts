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

export interface PublicRouteContext {
  params?: Record<string, string | string[]>;
}

export interface PublicRouteOptions {
  autoConnectDb?: boolean;
  defaultErrorMessage?: string;
}

export type PublicRouteHandler = (
  request: NextRequest,
  context: PublicRouteContext
) => Promise<NextResponse | Response>;

export function withPublicRoute(
  handler: PublicRouteHandler,
  options: PublicRouteOptions = {}
): WrappedRouteHandler {
  return async (request: NextRequest, rawRouteContext?: RawRouteContext) => {
    const requestMeta = buildErrorRequestContext(request);
    try {
      if (options.autoConnectDb !== false) {
        await connectToDatabase();
      }

      const params = await resolveRouteParams(rawRouteContext);
      const res = await handler(request, { params });
      await captureErrorResponse(res, requestMeta);
      return res;
    } catch (error) {
      return mapErrorToResponse(
        error,
        options.defaultErrorMessage || "Internal server error",
        requestMeta
      );
    }
  };
}
