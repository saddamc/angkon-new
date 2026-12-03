import crypto from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import type { ZodType } from "zod";
import { classifySeverity, recordError } from "@/server/observability/error-buffer";
import { AppError, type ErrorRequestContext } from "./api-errors";

export type RouteParamsValue = Record<string, string | string[] | undefined>;

export type RawRouteContext = {
  params?: Promise<RouteParamsValue> | RouteParamsValue;
};

export interface WrappedRouteHandler {
  (request: NextRequest): Promise<NextResponse | Response>;
  (
    request: NextRequest,
    context: { params: Promise<RouteParamsValue> }
  ): Promise<NextResponse | Response>;
}

export async function resolveRouteParams(
  rawRouteContext?: RawRouteContext
): Promise<Record<string, string | string[]> | undefined> {
  if (!rawRouteContext?.params) return undefined;
  const resolved =
    rawRouteContext.params instanceof Promise
      ? await rawRouteContext.params
      : rawRouteContext.params;
  return resolved as Record<string, string | string[]>;
}

export function buildErrorRequestContext(request: NextRequest): ErrorRequestContext {
  const path = request.nextUrl?.pathname || new URL(request.url).pathname;
  const search = request.nextUrl?.search || "";
  return {
    method: request.method,
    url: `${path}${search}`,
    requestId: crypto.randomUUID(),
  };
}

/**
 * Parses JSON request body and validates it with a Zod schema.
 * Invalid JSON raises `400 BadRequestError`; schema mismatches raise `ZodError`
 * which `mapErrorToResponse()` converts into structured `400 VALIDATION_ERROR`.
 */
export async function parseJsonBody<T>(
  request: NextRequest | Request,
  schema: ZodType<T>
): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new AppError(400, "Invalid JSON request body", "INVALID_JSON");
  }
  return schema.parse(raw);
}

/**
 * Parses URL query parameters against a Zod schema.
 */
export function parseSearchParams<T>(
  request: NextRequest | Request,
  schema: ZodType<T>
): T {
  const url = "nextUrl" in request && request.nextUrl ? request.nextUrl : new URL(request.url);
  const raw = Object.fromEntries(url.searchParams.entries());
  return schema.parse(raw);
}

/**
 * Mirrors ShaplaTrade's onSend error-buffer capture for responses returned directly
 * (e.g. 401/403 auth rejections or handler-returned 4xx/5xx JSON) without throwing.
 */
export async function captureErrorResponse(
  response: NextResponse | Response,
  requestMeta: ErrorRequestContext
): Promise<void> {
  if (response.status < 400) return;

  let message = `HTTP ${response.status}`;
  let code: string | undefined;

  try {
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const cloned = response.clone();
      const body = (await cloned.json()) as {
        error?: unknown;
        message?: unknown;
        code?: unknown;
      };
      if (typeof body?.error === "string") message = body.error;
      else if (typeof body?.message === "string") message = body.message;
      if (typeof body?.code === "string") code = body.code;
    }
  } catch {
    // Keep status-based fallback message if body cannot be cloned/parsed
  }

  recordError({
    timestamp: new Date().toISOString(),
    method: requestMeta.method || "API",
    url: requestMeta.url || "unknown",
    statusCode: response.status,
    message,
    code,
    requestId: requestMeta.requestId,
    severity: classifySeverity(response.status, response.status === 503),
  });
}
