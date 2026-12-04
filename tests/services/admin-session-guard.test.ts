/**
 * Behaviour of the administrator session guard against the database account
 * (audit H-6): a demoted or suspended administrator loses access at once, even
 * with an unexpired signed token, on admin routes and on the cron/admin routes.
 *
 * `User.findOne` is replaced by a small in-memory matcher, so the tests do not
 * depend on how the lookup query is written. Nothing contacts a database.
 */
import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { User } from "../../src/models/User.ts";
import { RateLimitBucket } from "../../src/models/RateLimitBucket.ts";
import {
  createAdminToken,
  requireAdminSessionCore,
  requireSuperAdminSessionCore,
} from "../../src/server/auth/admin-auth.ts";
import { authorizeCronOrAdmin } from "../../src/server/security/cron-auth.ts";
import * as courierSyncRoute from "../../src/app/api/cron/courier-sync/route.ts";
import * as metaSyncRoute from "../../src/app/api/cron/meta-sync/route.ts";
import * as reconcileRoute from "../../src/app/api/payments/reconcile/route.ts";
import { query, useFakeConnection } from "./helpers/fake-db.ts";

type Account = { email: string; name: string; role: string; isActive?: boolean };

const ADMIN_EMAIL = "staff@angkon.test";

/** Evaluates the subset of Mongo filters the guard can use: equality, $or, $in, $ne. */
function matches(doc: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  return Object.entries(filter).every(([key, cond]) => {
    if (key === "$or") return (cond as Record<string, unknown>[]).some((f) => matches(doc, f));
    if (key === "$and") return (cond as Record<string, unknown>[]).every((f) => matches(doc, f));
    const value = doc[key];
    if (cond && typeof cond === "object" && !Array.isArray(cond)) {
      const ops = cond as Record<string, unknown>;
      if ("$in" in ops && !(ops.$in as unknown[]).includes(value)) return false;
      if ("$ne" in ops && value === ops.$ne) return false;
      return true;
    }
    return value === cond;
  });
}

function useAccounts(t: { mock: { method: Function } }, accounts: Account[]) {
  t.mock.method(User, "findOne", (filter: Record<string, unknown>) =>
    query(accounts.find((a) => matches(a as unknown as Record<string, unknown>, filter)) ?? null)
  );
}

function cookie(role: "admin" | "superadmin", sub = ADMIN_EMAIL) {
  return `nb_admin_token=${createAdminToken({ sub, name: "Staff", role })}`;
}

function req(url: string, opts: { cookie?: string; auth?: string; method?: string } = {}) {
  return new NextRequest(url, {
    method: opts.method || "GET",
    headers: {
      ...(opts.cookie ? { cookie: opts.cookie } : {}),
      ...(opts.auth ? { authorization: opts.auth } : {}),
    },
  });
}

describe("admin session guard uses the database role", () => {
  let restoreConnection: () => void;
  const savedCron = process.env.CRON_SECRET;
  beforeEach(() => {
    restoreConnection = useFakeConnection();
    process.env.CRON_SECRET = "test-cron-secret-0123456789abcdef";
  });
  afterEach(() => {
    restoreConnection();
    if (savedCron === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = savedCron;
  });

  test("an active admin is authorized with the database role", async (t) => {
    useAccounts(t, [{ email: ADMIN_EMAIL, name: "Staff", role: "admin", isActive: true }]);
    const auth = await requireAdminSessionCore(
      req("http://localhost/api/admin/orders", { cookie: cookie("admin") })
    );
    assert.equal(auth.authorized, true);
    assert.equal(auth.role, "admin");
  });

  test("a suspended admin is refused with 401", async (t) => {
    useAccounts(t, [{ email: ADMIN_EMAIL, name: "Staff", role: "admin", isActive: false }]);
    const auth = await requireAdminSessionCore(
      req("http://localhost/api/admin/orders", { cookie: cookie("admin") })
    );
    assert.equal(auth.authorized, false);
    assert.equal(auth.response?.status, 401);
  });

  test("an admin demoted to customer is refused despite a valid admin token", async (t) => {
    useAccounts(t, [{ email: ADMIN_EMAIL, name: "Staff", role: "customer", isActive: true }]);
    const auth = await requireAdminSessionCore(
      req("http://localhost/api/admin/orders", { cookie: cookie("superadmin") })
    );
    assert.equal(auth.authorized, false);
    assert.equal(auth.response?.status, 401);
  });

  test("a customer whose display name equals the admin identifier cannot stand in for the admin", async (t) => {
    useAccounts(t, [{ email: "someone@example.com", name: ADMIN_EMAIL, role: "customer", isActive: true }]);
    const auth = await requireAdminSessionCore(
      req("http://localhost/api/admin/orders", { cookie: cookie("admin") })
    );
    assert.equal(auth.authorized, false);
  });

  test("a superadmin demoted to admin loses super admin routes", async (t) => {
    useAccounts(t, [{ email: ADMIN_EMAIL, name: "Staff", role: "admin", isActive: true }]);
    const auth = await requireSuperAdminSessionCore(
      req("http://localhost/api/admin/users", { cookie: cookie("superadmin") })
    );
    assert.equal(auth.authorized, false);
    assert.equal(auth.response?.status, 403);
  });

  test("Meta admin APIs need the database role superadmin, not only the token claim", async (t) => {
    useAccounts(t, [{ email: ADMIN_EMAIL, name: "Staff", role: "admin", isActive: true }]);
    const auth = await requireAdminSessionCore(
      req("http://localhost/api/admin/meta/ads/account", { cookie: cookie("superadmin") })
    );
    assert.equal(auth.authorized, false);
    assert.equal(auth.response?.status, 403);
    assert.deepEqual(await auth.response?.json(), {
      error: "Forbidden: Super Administrator privileges required.",
    });
  });

  test("Meta admin APIs stay open to an active database superadmin", async (t) => {
    useAccounts(t, [{ email: ADMIN_EMAIL, name: "Staff", role: "superadmin", isActive: true }]);
    const auth = await requireAdminSessionCore(
      req("http://localhost/api/admin/meta/ads/account", { cookie: cookie("superadmin") })
    );
    assert.equal(auth.authorized, true);
    assert.equal(auth.role, "superadmin");
  });

  describe("cron routes with an admin cookie", () => {
    test("authorizeCronOrAdmin accepts an active admin cookie", async (t) => {
      useAccounts(t, [{ email: ADMIN_EMAIL, name: "Staff", role: "admin", isActive: true }]);
      const result = await authorizeCronOrAdmin(
        req("http://localhost/api/cron/email-outbox", { cookie: cookie("admin") })
      );
      assert.equal(result.authorized, true);
    });

    test("authorizeCronOrAdmin refuses a suspended admin's cookie", async (t) => {
      useAccounts(t, [{ email: ADMIN_EMAIL, name: "Staff", role: "admin", isActive: false }]);
      const result = await authorizeCronOrAdmin(
        req("http://localhost/api/cron/email-outbox", { cookie: cookie("admin") })
      );
      assert.equal(result.authorized, false);
    });

    test("authorizeCronOrAdmin with requireSuperAdminCookie uses the database role", async (t) => {
      useAccounts(t, [{ email: ADMIN_EMAIL, name: "Staff", role: "admin", isActive: true }]);
      const result = await authorizeCronOrAdmin(
        req("http://localhost/api/admin/meta/capi/drain", { cookie: cookie("superadmin") }),
        { requireSuperAdminCookie: true }
      );
      assert.equal(result.authorized, false);
    });

    test("courier sync refuses a suspended admin's cookie", async (t) => {
      useAccounts(t, [{ email: ADMIN_EMAIL, name: "Staff", role: "admin", isActive: false }]);
      const res = await courierSyncRoute.POST(
        req("http://localhost/api/cron/courier-sync", { cookie: cookie("admin"), method: "POST" })
      );
      assert.equal(res.status, 401);
    });

    test("meta sync refuses a superadmin token whose account is now admin", async (t) => {
      useAccounts(t, [{ email: ADMIN_EMAIL, name: "Staff", role: "admin", isActive: true }]);
      const res = await metaSyncRoute.POST(
        req("http://localhost/api/cron/meta-sync", { cookie: cookie("superadmin"), method: "POST" })
      );
      assert.equal(res.status, 401);
    });

    test("payment reconcile refuses a suspended admin's cookie", async (t) => {
      useAccounts(t, [{ email: ADMIN_EMAIL, name: "Staff", role: "admin", isActive: false }]);
      t.mock.method(RateLimitBucket, "findOneAndUpdate", () => query({ count: 1 }));
      const res = await reconcileRoute.POST(
        req("http://localhost/api/payments/reconcile?dryRun=1", { cookie: cookie("admin"), method: "POST" })
      );
      assert.equal(res.status, 401);
    });
  });
});
