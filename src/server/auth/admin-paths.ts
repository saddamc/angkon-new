/**
 * Paths only a super administrator may use: the Meta Events Manager pages and
 * the Meta / pixel admin APIs. Shared by the edge proxy (token claim, fast
 * path) and `requireAdminSessionCore` (database role, authoritative), so a
 * demoted super admin is refused even with an unexpired token.
 *
 * Pure string logic: safe to import from the edge proxy.
 */
export function isSuperAdminOnlyPath(pathname: string): boolean {
  return (
    pathname.startsWith("/admin/meta") ||
    pathname.startsWith("/admin/pixel") ||
    pathname.startsWith("/api/admin/meta") ||
    pathname.startsWith("/api/admin/pixel") ||
    pathname.startsWith("/api/admin/settings/pixel")
  );
}
