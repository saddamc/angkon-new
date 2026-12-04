import { NextRequest, NextResponse } from "next/server";
import { resolveSessionUserId } from "@/server/auth/auth";
import { User, type IUser } from "@/models/User";
import { connectToDatabase } from "@/server/db/mongodb";
import { mapErrorToResponse } from "./api-errors";
import {
  buildErrorRequestContext,
  captureErrorResponse,
  resolveRouteParams,
  type RawRouteContext,
  type WrappedRouteHandler,
} from "./route-helpers";

export interface CustomerRouteContext {
  userId?: string | null;
  user?: IUser | null;
  params?: Record<string, string | string[]>;
}

export interface CustomerRouteOptions {
  requireAuth?: boolean;
  autoConnectDb?: boolean;
}

export type CustomerRouteHandler = (
  request: NextRequest,
  context: CustomerRouteContext
) => Promise<NextResponse | Response>;

export function withCustomerRoute(
  handler: CustomerRouteHandler,
  options: CustomerRouteOptions = {}
): WrappedRouteHandler {
  return async (request: NextRequest, rawRouteContext?: RawRouteContext) => {
    const requestMeta = buildErrorRequestContext(request);
    try {
      if (options.autoConnectDb !== false) {
        await connectToDatabase();
      }

      const userId = await resolveSessionUserId(request);
      let user: IUser | null = null;

      if (userId) {
        user = await User.findById(userId);
      }

      if (options.requireAuth && (!userId || !user)) {
        const denied = NextResponse.json(
          { error: "Authentication required", code: "UNAUTHORIZED" },
          { status: 401 }
        );
        await captureErrorResponse(denied, requestMeta);
        return denied;
      }

      const params = await resolveRouteParams(rawRouteContext);

      const context: CustomerRouteContext = {
        userId,
        user,
        params,
      };

      const res = await handler(request, context);
      await captureErrorResponse(res, requestMeta);
      return res;
    } catch (error) {
      return mapErrorToResponse(error, "Internal server error", requestMeta);
    }
  };
}
