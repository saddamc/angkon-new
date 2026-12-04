import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import {
  classifySeverity,
  isInfrastructureError,
  recordError,
} from "@/server/observability/error-buffer";
import { getServerConfig } from "@/server/env/config";

export class HttpError extends Error {
  public readonly status: number;
  public readonly statusCode: number;
  public readonly code?: string;
  public readonly details?: unknown;
  public readonly retryable?: boolean;

  constructor(
    message: string,
    status = 500,
    code?: string,
    details?: unknown,
    retryable?: boolean
  ) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.statusCode = status;
    this.code = code;
    this.details = details;
    this.retryable = retryable;
    if (typeof Error.captureStackTrace === "function") {
      Error.captureStackTrace(this, new.target);
    }
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * ShaplaTrade-compatible typed application error `(statusCode, message, code, details?)`.
 * Extends `HttpError` so existing `instanceof HttpError` checks work seamlessly.
 */
export class AppError extends HttpError {
  constructor(
    statusCode: number,
    message: string,
    code: string,
    details?: Record<string, unknown>,
    retryable?: boolean
  ) {
    super(message, statusCode, code, details, retryable);
    this.name = "AppError";
  }
}

export const Errors = {
  badRequest: (message: string, details?: Record<string, unknown>) =>
    new AppError(400, message, "BAD_REQUEST", details),

  unauthorized: (message = "Authentication required.") =>
    new AppError(401, message, "UNAUTHORIZED"),

  forbidden: (message = "You do not have permission to perform this action.") =>
    new AppError(403, message, "FORBIDDEN"),

  notFound: (resource = "Resource") =>
    new AppError(404, `${resource} not found.`, "NOT_FOUND"),

  conflict: (message: string, details?: Record<string, unknown>) =>
    new AppError(409, message, "CONFLICT", details),

  locked: (message: string, details?: Record<string, unknown>) =>
    new AppError(423, message, "ACCOUNT_LOCKED", details),

  rateLimited: (message = "Too many requests. Please try again later.") =>
    new AppError(429, message, "RATE_LIMITED"),

  serviceUnavailable: (
    message = "Service temporarily unavailable.",
    details?: Record<string, unknown>
  ) => new AppError(503, message, "SERVICE_UNAVAILABLE", details, true),

  internal: (message = "An unexpected error occurred.") =>
    new AppError(500, message, "INTERNAL_ERROR"),
} as const;

export class BadRequestError extends HttpError {
  constructor(message = "Bad request", code = "BAD_REQUEST", details?: unknown) {
    super(message, 400, code, details);
    this.name = "BadRequestError";
  }
}

export class UnauthorizedError extends HttpError {
  constructor(message = "Unauthorized", code = "UNAUTHORIZED", details?: unknown) {
    super(message, 401, code, details);
    this.name = "UnauthorizedError";
  }
}

export class ForbiddenError extends HttpError {
  constructor(message = "Forbidden", code = "FORBIDDEN", details?: unknown) {
    super(message, 403, code, details);
    this.name = "ForbiddenError";
  }
}

export class NotFoundError extends HttpError {
  constructor(message = "Not found", code = "NOT_FOUND", details?: unknown) {
    super(message, 404, code, details);
    this.name = "NotFoundError";
  }
}

export class ConflictError extends HttpError {
  constructor(message = "Conflict", code = "CONFLICT", details?: unknown) {
    super(message, 409, code, details);
    this.name = "ConflictError";
  }
}

export class TooManyRequestsError extends HttpError {
  constructor(message = "Too many requests", code = "RATE_LIMITED", details?: unknown) {
    super(message, 429, code, details);
    this.name = "TooManyRequestsError";
  }
}

export class ServiceUnavailableError extends HttpError {
  constructor(message = "Service unavailable", code = "SERVICE_UNAVAILABLE", details?: unknown) {
    super(message, 503, code, details, true);
    this.name = "ServiceUnavailableError";
  }
}

export interface ErrorRequestContext {
  method?: string;
  url?: string;
  requestId?: string;
}

function recordMappedError(
  statusCode: number,
  message: string,
  code: string | undefined,
  error: unknown,
  requestMeta?: ErrorRequestContext,
  isInfraFailure = false
): void {
  recordError({
    timestamp: new Date().toISOString(),
    method: requestMeta?.method || "API",
    url: requestMeta?.url || "unknown",
    statusCode,
    message,
    code,
    requestId: requestMeta?.requestId,
    stack: error instanceof Error ? error.stack : undefined,
    severity: classifySeverity(statusCode, isInfraFailure),
  }, error);
}

export function mapErrorToResponse(
  error: unknown,
  defaultMessage = "Internal server error",
  requestMeta?: ErrorRequestContext
): NextResponse {
  const requestId = requestMeta?.requestId || crypto.randomUUID();
  const metaWithId: ErrorRequestContext = { ...requestMeta, requestId };
  const isProduction = getServerConfig().env.nodeEnvIsProduction;

  if (error instanceof HttpError) {
    const infra = error.status >= 500 && isInfrastructureError(error);
    recordMappedError(error.status, error.message, error.code, error, metaWithId, infra);
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        requestId,
        ...(error.details !== undefined ? { details: error.details } : {}),
        ...(error.retryable ? { retryable: true } : {}),
      },
      { status: error.status }
    );
  }

  if (error instanceof ZodError) {
    const details: Record<string, string[]> = {};
    for (const issue of error.issues) {
      const path = issue.path.join(".") || "_root";
      if (!details[path]) details[path] = [];
      details[path].push(issue.message);
    }
    const summaryMessage =
      error.issues[0]?.message && error.issues[0].message !== "Invalid input"
        ? error.issues[0].message
        : "Validation failed.";
    recordMappedError(400, summaryMessage, "VALIDATION_ERROR", error, metaWithId);
    return NextResponse.json(
      {
        error: summaryMessage,
        code: "VALIDATION_ERROR",
        details,
        requestId,
      },
      { status: 400 }
    );
  }

  if (error && typeof error === "object") {
    const err = error as Record<string, unknown>;

    // MongoDB duplicate key error
    if (err.code === 11000) {
      recordMappedError(
        409,
        "A record with this identifier already exists.",
        "DUPLICATE_KEY",
        error,
        metaWithId
      );
      return NextResponse.json(
        {
          error: "A record with this identifier already exists.",
          code: "DUPLICATE_KEY",
          requestId,
        },
        { status: 409 }
      );
    }

    // Mongoose schema validation error
    if (err.name === "ValidationError") {
      const msg = typeof err.message === "string" && err.message ? err.message : "Validation failed.";
      recordMappedError(400, msg, "VALIDATION_ERROR", error, metaWithId);
      return NextResponse.json(
        {
          error: isProduction ? "One or more submitted fields failed validation." : msg,
          code: "VALIDATION_ERROR",
          requestId,
        },
        { status: 400 }
      );
    }

    // Mongoose CastError (e.g. invalid ObjectId)
    if (err.name === "CastError") {
      recordMappedError(400, "Invalid identifier format.", "INVALID_ID", error, metaWithId);
      return NextResponse.json(
        {
          error: "Invalid identifier format.",
          code: "INVALID_ID",
          requestId,
        },
        { status: 400 }
      );
    }
  }

  if (isInfrastructureError(error)) {
    const rawMsg = error instanceof Error ? error.message : "Database service temporarily unavailable.";
    console.error(`[API Infrastructure Error] (${requestId}):`, error);
    recordMappedError(503, rawMsg, "DATABASE_UNAVAILABLE", error, metaWithId, true);
    return NextResponse.json(
      {
        error: isProduction ? "Database service temporarily unavailable." : rawMsg,
        code: "DATABASE_UNAVAILABLE",
        requestId,
        retryable: true,
      },
      { status: 503 }
    );
  }

  console.error(`[Unhandled API Error] (${requestId}):`, error);
  const rawMessage = error instanceof Error ? error.message : defaultMessage;
  recordMappedError(500, rawMessage || defaultMessage, "INTERNAL_ERROR", error, metaWithId);

  return NextResponse.json(
    {
      error: isProduction ? defaultMessage : rawMessage || defaultMessage,
      code: "INTERNAL_ERROR",
      requestId,
    },
    { status: 500 }
  );
}
