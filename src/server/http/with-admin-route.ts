import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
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
  /**
   * Builds the response for an error the handler did not catch, instead of
   * `mapErrorToResponse`. Lets a route keep the exact error body and status it
   * returned before it moved onto this wrapper (see `plainErrorResponse`).
   * A request-body `ZodError` never reaches it: that is always answered with
   * the standard 400 `VALIDATION_ERROR` from `mapErrorToResponse`.
   */
  onError?: (error: unknown) => NextResponse | Response;
}

/**
 * An `onError` that logs the error under `logLabel` and answers with
 * `{ error: message, ...extra }`: the body admin routes used before the wrapper.
 */
export function plainErrorResponse(
  logLabel: string,
  message: string,
  init: { status?: number; headers?: Record<string, string>; extra?: Record<string, unknown> } = {}
): (error: unknown) => NextResponse {
  return (error: unknown) => {
    console.error(logLabel, error);
    return NextResponse.json(
      { error: message, ...(init.extra || {}) },
      { status: init.status ?? 500, ...(init.headers ? { headers: init.headers } : {}) }
    );
  };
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
      if (options.onError && !(error instanceof ZodError)) {
        const res = options.onError(error);
        await captureErrorResponse(res, requestMeta);
        return res;
      }
      return mapErrorToResponse(
        error,
        options.defaultErrorMessage || "Internal server error",
        requestMeta
      );
    }
  };
}
