import { NextRequest, NextResponse } from "next/server";
import {
  requireAdminSession,
  requireAdminSessionCore,
  requireSuperAdminSession,
  requireSuperAdminSessionCore,
} from "@/server/auth/admin-auth";
import { DEFAULT_TENANT_ID } from "@/server/auth/tenant";
import { connectToDatabase } from "@/server/db/mongodb";
import { mapErrorToResponse } from "./api-errors";
import {
  buildErrorRequestContext,
  captureErrorResponse,
  resolveRouteParams,
  type RawRouteContext,
  type WrappedRouteHandler,
} from "./route-helpers";

export interface AdminRouteContext {
  user: string;
  role: string;
  tenantId: string;
  authorizedTenants: string[];
  isSuperAdmin: boolean;
  params?: Record<string, string | string[]>;
}

export interface AdminRouteOptions {
  superAdminOnly?: boolean;
  /** True only for Meta suite admin/superadmin endpoints gated by isMetaSuiteEnabled(). */
  requireMetaSuite?: boolean;
  autoConnectDb?: boolean;
  defaultErrorMessage?: string;
}

export type AdminRouteHandler = (
  request: NextRequest,
  context: AdminRouteContext
) => Promise<NextResponse | Response>;

export function withAdminRoute(
  handler: AdminRouteHandler,
  options: AdminRouteOptions = {}
): WrappedRouteHandler {
  return async (request: NextRequest, rawRouteContext?: RawRouteContext) => {
    const requestMeta = buildErrorRequestContext(request);
    try {
      const auth = options.superAdminOnly
        ? options.requireMetaSuite
          ? await requireSuperAdminSession(request)
          : await requireSuperAdminSessionCore(request)
        : options.requireMetaSuite
          ? await requireAdminSession(request)
          : await requireAdminSessionCore(request);

      if (!auth.authorized) {
        const denied = auth.response || NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        await captureErrorResponse(denied, requestMeta);
        return denied;
      }

      if (options.autoConnectDb !== false) {
        await connectToDatabase();
      }

      const params = await resolveRouteParams(rawRouteContext);

      const context: AdminRouteContext = {
        user: auth.user || "admin",
        role: auth.role || "admin",
        tenantId: auth.tenantId || DEFAULT_TENANT_ID,
        authorizedTenants: auth.authorizedTenants || [auth.tenantId || DEFAULT_TENANT_ID],
        isSuperAdmin: auth.role === "superadmin" || Boolean(options.superAdminOnly),
        params,
      };

      const res = await handler(request, context);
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
