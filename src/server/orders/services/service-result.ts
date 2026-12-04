/**
 * Result returned by order services to their API routes. The route only turns
 * it into an HTTP response: `NextResponse.json(result.data, result)`.
 */
export interface OrderServiceResult {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
  headers?: Record<string, string>;
}

/** Same call shape as `NextResponse.json(data, init)`, so moved route code reads the same. */
export function reply(
  data: unknown,
  init: { status?: number; headers?: Record<string, string> } = {}
): OrderServiceResult {
  return { status: init.status ?? 200, data, ...(init.headers ? { headers: init.headers } : {}) };
}
