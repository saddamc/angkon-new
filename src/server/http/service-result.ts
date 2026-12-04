/**
 * What a domain service returns to its route: an HTTP status and a JSON body,
 * plus optional headers. Services never touch NextRequest / NextResponse; the
 * route turns this into `NextResponse.json(result.data, { status, headers })`.
 */
export interface ServiceResult {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
  headers?: Record<string, string>;
}

export function serviceReply(
  data: unknown,
  init: { status?: number; headers?: Record<string, string> } = {}
): ServiceResult {
  return { status: init.status ?? 200, data, ...(init.headers ? { headers: init.headers } : {}) };
}
