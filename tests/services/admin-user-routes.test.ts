/**
 * Behaviour of the administrator account routes (super admin only):
 * GET/POST /api/admin/users, PATCH /api/admin/users/[id] and
 * POST /api/admin/users/[id]/password.
 *
 * Written against the routes before their logic moved into a service and run
 * unchanged after. Models and the rate-limit store are stubbed; nothing
 * contacts a database.
 */
import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { User } from "../../src/models/User.ts";
import { AdminAuditLog } from "../../src/models/AdminAuditLog.ts";
import { RateLimitBucket } from "../../src/models/RateLimitBucket.ts";
import { createAdminToken, requireAdminSessionCore } from "../../src/server/auth/admin-auth.ts";
import { verifyPassword } from "../../src/server/auth/auth.ts";
import * as usersRoute from "../../src/app/api/admin/users/route.ts";
import * as userRoute from "../../src/app/api/admin/users/[id]/route.ts";
import * as passwordRoute from "../../src/app/api/admin/users/[id]/password/route.ts";
import { query, useFakeConnection } from "./helpers/fake-db.ts";

const BASE = "http://localhost:3000/api/admin/users";
const ME = "boss@angkon.test";
const TARGET_ID = "65a1b2c3d4e5f60718293a4b";
const OTHER_ID = "65a1b2c3d4e5f60718293a4c";

type Role = "admin" | "superadmin";
const cookieFor = (role: Role) => `nb_admin_token=${createAdminToken({ sub: ME, name: "Boss", role })}`;

function req(path: string, method: string, opts: { role?: Role | null; body?: unknown; raw?: string } = {}) {
  const role = opts.role === undefined ? "superadmin" : opts.role;
  return new NextRequest(`${BASE}${path}`, {
    method,
    headers: {
      ...(role ? { cookie: cookieFor(role) } : {}),
      "content-type": "application/json",
      "user-agent": "node-test",
    },
    ...(opts.raw !== undefined ? { body: opts.raw } : opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

/** Response status and body, without the random requestId of mapped errors. */
async function json(res: Response) {
  const data = await res.json();
  if (data && typeof data === "object") delete data.requestId;
  return { status: res.status, data };
}

/** A mutable admin document like the one `User.findById` returns. */
function adminDoc(extra: Record<string, unknown> = {}) {
  const doc: Record<string, any> = {
    _id: TARGET_ID,
    name: "Staff",
    email: "staff@angkon.test",
    phone: "",
    role: "admin",
    isActive: true,
    emailVerified: true,
    password: "old-hash",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    ...extra,
  };
  doc.save = async () => doc;
  return doc;
}

describe("administrator account routes", () => {
  let restoreConnection: () => void;
  beforeEach(() => {
    restoreConnection = useFakeConnection();
  });
  afterEach(() => restoreConnection());

  /**
   * Signs the caller in with `role` (the account lookup in requireAdminSessionCore uses $or),
   * lets the rate limiter pass and stubs the audit log.
   */
  function setup(
    t: test.TestContext,
    opts: { role?: Role; emailTaken?: boolean; rateCount?: number } = {}
  ) {
    const userFindOne = t.mock.method(User, "findOne", ((filter: any) =>
      filter?.$or
        ? query({ role: opts.role ?? "superadmin", isActive: true })
        : query(opts.emailTaken ? { _id: OTHER_ID } : null)) as never);
    t.mock.method(RateLimitBucket, "findOneAndUpdate", (() =>
      Promise.resolve({ count: opts.rateCount ?? 1, windowStart: new Date(), expiresAt: new Date(Date.now() + 3600_000) })) as never);
    t.mock.method(RateLimitBucket, "findOne", (() => query(null)) as never);
    const audit = t.mock.method(AdminAuditLog, "create", (() => Promise.resolve({})) as never);
    t.mock.method(console, "warn", () => {});
    t.mock.method(console, "error", () => {});
    return { userFindOne, audit };
  }

  test("every route answers 401 without a session and 403 for a plain admin", async (t) => {
    setup(t, { role: "admin" });
    const handlers: Array<[string, string, (r: NextRequest, c?: any) => Promise<Response>, unknown]> = [
      ["", "GET", usersRoute.GET, undefined],
      ["", "POST", usersRoute.POST, {}],
      [`/${TARGET_ID}`, "PATCH", userRoute.PATCH, { isActive: false }],
      [`/${TARGET_ID}/password`, "POST", passwordRoute.POST, { newPassword: "longenough" }],
    ];
    for (const [path, method, handler, body] of handlers) {
      const anonymous = await json(await handler(req(path, method, { role: null, body }), ctx(TARGET_ID)));
      const expected = (await requireAdminSessionCore(req(path, method, { role: null }))).response!;
      assert.deepEqual(anonymous, { status: 401, data: await expected.json() }, `${method} ${path} anonymous`);

      const plainAdmin = await json(await handler(req(path, method, { role: "admin", body }), ctx(TARGET_ID)));
      assert.deepEqual(
        plainAdmin,
        { status: 403, data: { error: "Forbidden: Super Administrator privileges required." } },
        `${method} ${path} plain admin`
      );
    }
  });

  describe("GET /api/admin/users", () => {
    test("lists admins and super admins with safe defaults and no password", async (t) => {
      setup(t);
      const find = t.mock.method(User, "find", (() =>
        query([
          { _id: TARGET_ID, name: "Staff", email: "staff@angkon.test", role: "admin", isActive: false, emailVerified: 1 },
          { _id: OTHER_ID, email: "x@angkon.test" },
        ])) as never);

      const res = await usersRoute.GET(req("", "GET"));

      assert.equal(res.headers.get("cache-control"), "no-store");
      assert.deepEqual(await json(res), {
        status: 200,
        data: {
          me: { role: "superadmin", identifier: ME },
          users: [
            { id: TARGET_ID, name: "Staff", email: "staff@angkon.test", phone: "", role: "admin", isActive: false, emailVerified: true, createdAt: null, updatedAt: null },
            { id: OTHER_ID, name: "", email: "x@angkon.test", phone: "", role: "admin", isActive: true, emailVerified: false, createdAt: null, updatedAt: null },
          ],
        },
      });
      assert.deepEqual(find.mock.calls[0].arguments[0], { role: { $in: ["admin", "superadmin"] } });
    });
  });

  describe("POST /api/admin/users", () => {
    const valid = { name: "  New Admin ", email: " New@Angkon.TEST ", phone: "01712 345678", password: "s3cret-pass" };

    test("validates every field with the same messages", async (t) => {
      setup(t);
      const create = t.mock.method(User, "create", (() => Promise.resolve({})) as never);
      const cases: Array<[Record<string, unknown>, string]> = [
        [{ ...valid, name: "A" }, "Name must be between 2 and 80 characters."],
        [{ ...valid, email: "not-an-email" }, "Enter a valid email address."],
        [{ ...valid, phone: "abc" }, "Enter a valid phone number."],
        [{ ...valid, password: "short" }, "Password must be between 8 and 128 characters."],
        [{ ...valid, role: "owner" }, "Role must be admin or superadmin."],
      ];
      for (const [body, message] of cases) {
        const { status, data } = await json(await usersRoute.POST(req("", "POST", { body })));
        assert.equal(status, 400, message);
        assert.equal(data.code, "VALIDATION_ERROR");
        assert.equal(data.error, message);
      }
      assert.equal(create.mock.callCount(), 0);
    });

    test("invalid JSON answers 400", async (t) => {
      setup(t);
      const { status, data } = await json(await usersRoute.POST(req("", "POST", { raw: "{nope" })));
      assert.equal(status, 400);
      assert.equal(data.code, "INVALID_JSON");
    });

    test("refuses an email that already has an account", async (t) => {
      const { userFindOne } = setup(t, { emailTaken: true });
      const create = t.mock.method(User, "create", (() => Promise.resolve({})) as never);
      assert.deepEqual(await json(await usersRoute.POST(req("", "POST", { body: valid }))), {
        status: 409,
        data: { error: "An account with that email already exists.", code: "CONFLICT" },
      });
      const emailLookup = userFindOne.mock.calls.find((c) => !(c.arguments[0] as any)?.$or)!;
      assert.deepEqual(emailLookup.arguments[0], { email: "new@angkon.test" });
      assert.equal(create.mock.callCount(), 0);
    });

    test("creates a verified admin with a hashed password and an audit entry", async (t) => {
      const { audit } = setup(t);
      const create = t.mock.method(User, "create", ((doc: Record<string, unknown>) =>
        Promise.resolve({ _id: TARGET_ID, ...doc })) as never);

      const res = await usersRoute.POST(req("", "POST", { body: valid }));

      assert.equal(res.status, 201);
      assert.equal(res.headers.get("cache-control"), "no-store");
      const created = create.mock.calls[0].arguments[0] as Record<string, any>;
      assert.equal(created.name, "New Admin");
      assert.equal(created.email, "new@angkon.test");
      assert.equal(created.phone, "01712 345678");
      assert.equal(created.role, "admin", "role defaults to admin");
      assert.equal(created.isActive, true);
      assert.equal(created.emailVerified, true);
      assert.ok(created.emailVerifiedAt instanceof Date);
      assert.equal(created.source, "admin");
      assert.notEqual(created.password, valid.password);
      assert.ok(verifyPassword(valid.password, created.password), "the stored password is a hash of the one sent");

      const { data } = await json(res);
      assert.equal(data.ok, true);
      assert.equal(data.user.id, TARGET_ID);
      assert.equal(data.user.email, "new@angkon.test");
      assert.equal("password" in data.user, false);

      const entry = audit.mock.calls[0].arguments[0] as Record<string, any>;
      assert.equal(entry.action, "admin.user.create");
      assert.equal(entry.actor, ME);
      assert.equal(entry.targetId, "new@angkon.test");
      assert.deepEqual(entry.after, { name: "New Admin", email: "new@angkon.test", role: "admin" });
    });

    test("super admin role is accepted in any letter case", async (t) => {
      setup(t);
      const create = t.mock.method(User, "create", ((doc: Record<string, unknown>) =>
        Promise.resolve({ _id: TARGET_ID, ...doc })) as never);
      await usersRoute.POST(req("", "POST", { body: { ...valid, role: " SuperAdmin " } }));
      assert.equal((create.mock.calls[0].arguments[0] as any).role, "superadmin");
    });

    test("the rate limiter refuses after 20 creations an hour", async (t) => {
      setup(t, { rateCount: 999 });
      const create = t.mock.method(User, "create", (() => Promise.resolve({})) as never);
      const res = await usersRoute.POST(req("", "POST", { body: valid }));
      assert.equal(res.status, 429);
      assert.match((await res.json()).error, /Too many administrator accounts created/);
      assert.equal(create.mock.callCount(), 0);
    });
  });

  describe("PATCH /api/admin/users/[id]", () => {
    function stubTarget(t: test.TestContext, target: Record<string, any> | null, otherSupers = 1) {
      const findById = t.mock.method(User, "findById", (() => query(target)) as never);
      const count = t.mock.method(User, "countDocuments", (() => Promise.resolve(otherSupers)) as never);
      const save = target ? t.mock.method(target, "save") : null;
      return { findById, count, save };
    }

    test("rejects an invalid id and an empty change", async (t) => {
      setup(t);
      stubTarget(t, adminDoc());
      assert.deepEqual(await json(await userRoute.PATCH(req("/nope", "PATCH", { body: { isActive: false } }), ctx("nope"))), {
        status: 400,
        data: { error: "Invalid administrator id.", code: "BAD_REQUEST" },
      });
      const empty = await json(await userRoute.PATCH(req(`/${TARGET_ID}`, "PATCH", { body: {} }), ctx(TARGET_ID)));
      assert.equal(empty.status, 400);
      assert.equal(empty.data.code, "VALIDATION_ERROR");
      assert.equal(empty.data.error, "Nothing to update.");
    });

    test("isActive must be a boolean and role admin or superadmin", async (t) => {
      setup(t);
      stubTarget(t, adminDoc());
      for (const body of [{ isActive: "false" }, { role: "owner" }]) {
        const { status, data } = await json(await userRoute.PATCH(req(`/${TARGET_ID}`, "PATCH", { body }), ctx(TARGET_ID)));
        assert.equal(status, 400);
        assert.equal(data.code, "VALIDATION_ERROR");
      }
    });

    test("a missing account or a customer account is not found (message as today)", async (t) => {
      setup(t);
      for (const target of [null, adminDoc({ role: "customer" })]) {
        t.mock.method(User, "findById", (() => query(target)) as never);
        assert.deepEqual(await json(await userRoute.PATCH(req(`/${TARGET_ID}`, "PATCH", { body: { isActive: false } }), ctx(TARGET_ID))), {
          status: 404,
          // Errors.notFound appends " not found." to its argument.
          data: { error: "Administrator not found. not found.", code: "NOT_FOUND" },
        });
      }
    });

    test("an admin cannot change their own role or suspend themselves", async (t) => {
      setup(t);
      const { save } = stubTarget(t, adminDoc({ email: ME.toUpperCase(), role: "superadmin" }));
      for (const body of [{ role: "admin" }, { isActive: false }]) {
        assert.deepEqual(await json(await userRoute.PATCH(req(`/${TARGET_ID}`, "PATCH", { body }), ctx(TARGET_ID))), {
          status: 400,
          data: { error: "You cannot change your own role or suspend your own account.", code: "BAD_REQUEST" },
        });
      }
      assert.equal(save!.mock.callCount(), 0);
    });

    test("the last active super admin cannot be demoted or suspended", async (t) => {
      setup(t);
      const { count, save } = stubTarget(t, adminDoc({ role: "superadmin" }), 0);
      for (const body of [{ role: "admin" }, { isActive: false }]) {
        assert.deepEqual(await json(await userRoute.PATCH(req(`/${TARGET_ID}`, "PATCH", { body }), ctx(TARGET_ID))), {
          status: 400,
          data: { error: "At least one active super administrator must remain.", code: "BAD_REQUEST" },
        });
      }
      assert.deepEqual(count.mock.calls[0].arguments[0], { _id: { $ne: TARGET_ID }, role: "superadmin", isActive: { $ne: false } });
      assert.equal(save!.mock.callCount(), 0);
    });

    test("suspends an admin, saves it, audits it and returns the account", async (t) => {
      const { audit } = setup(t);
      const target = adminDoc();
      const { save, findById } = stubTarget(t, target);

      const res = await userRoute.PATCH(req(`/${TARGET_ID}`, "PATCH", { body: { isActive: false } }), ctx(TARGET_ID));

      assert.equal(res.status, 200);
      assert.equal(res.headers.get("cache-control"), "no-store");
      assert.equal(findById.mock.calls[0].arguments[0], TARGET_ID);
      assert.equal(save!.mock.callCount(), 1);
      assert.equal(target.isActive, false);
      assert.deepEqual((await json(res)).data, {
        ok: true,
        user: {
          id: TARGET_ID,
          name: "Staff",
          email: "staff@angkon.test",
          phone: "",
          role: "admin",
          isActive: false,
          emailVerified: true,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-02T00:00:00.000Z",
        },
      });
      const entry = audit.mock.calls[0].arguments[0] as Record<string, any>;
      assert.equal(entry.action, "admin.user.update");
      assert.equal(entry.targetId, "staff@angkon.test");
      assert.deepEqual(entry.before, { role: "admin", isActive: true });
      assert.deepEqual(entry.after, { role: "admin", isActive: false });
    });

    test("demoting a super admin works while another active one remains", async (t) => {
      setup(t);
      const target = adminDoc({ role: "superadmin" });
      stubTarget(t, target, 1);
      const res = await userRoute.PATCH(req(`/${TARGET_ID}`, "PATCH", { body: { role: " ADMIN " } }), ctx(TARGET_ID));
      assert.equal(res.status, 200);
      assert.equal(target.role, "admin");
    });
  });

  describe("POST /api/admin/users/[id]/password", () => {
    function stubTarget(t: test.TestContext, target: Record<string, any> | null) {
      let selected: unknown;
      const q = query(target);
      const findById = t.mock.method(User, "findById", (() => ({
        ...q,
        select: (fields: unknown) => {
          selected = fields;
          return q;
        },
      })) as never);
      const save = target ? t.mock.method(target, "save") : null;
      return { findById, save, selected: () => selected };
    }

    test("rejects an invalid id and a short password", async (t) => {
      setup(t);
      stubTarget(t, adminDoc());
      assert.deepEqual(await json(await passwordRoute.POST(req("/nope/password", "POST", { body: { newPassword: "longenough" } }), ctx("nope"))), {
        status: 400,
        data: { error: "Invalid administrator id.", code: "BAD_REQUEST" },
      });
      const short = await json(await passwordRoute.POST(req(`/${TARGET_ID}/password`, "POST", { body: { newPassword: "short" } }), ctx(TARGET_ID)));
      assert.equal(short.status, 400);
      assert.equal(short.data.error, "New password must be between 8 and 128 characters.");
    });

    test("a missing account is not found (message as today)", async (t) => {
      setup(t);
      stubTarget(t, null);
      assert.deepEqual(await json(await passwordRoute.POST(req(`/${TARGET_ID}/password`, "POST", { body: { newPassword: "longenough" } }), ctx(TARGET_ID))), {
        status: 404,
        data: { error: "Administrator not found. not found.", code: "NOT_FOUND" },
      });
    });

    test("stores a hash of the new password and audits the reset without the password", async (t) => {
      const { audit } = setup(t);
      const target = adminDoc();
      const { save, selected } = stubTarget(t, target);

      const res = await passwordRoute.POST(req(`/${TARGET_ID}/password`, "POST", { body: { newPassword: "brand-new-pass" } }), ctx(TARGET_ID));

      assert.deepEqual(await json(res), { status: 200, data: { ok: true } });
      assert.equal(res.headers.get("cache-control"), "no-store");
      assert.equal(selected(), "+password");
      assert.equal(save!.mock.callCount(), 1);
      assert.ok(verifyPassword("brand-new-pass", target.password));
      const entry = audit.mock.calls[0].arguments[0] as Record<string, any>;
      assert.equal(entry.action, "admin.user.password");
      assert.equal(entry.targetId, "staff@angkon.test");
      assert.deepEqual(Object.keys(entry.after), ["resetAt"]);
      assert.ok(!JSON.stringify(entry).includes("brand-new-pass"));
    });

    test("the rate limiter refuses after 10 resets in 15 minutes", async (t) => {
      setup(t, { rateCount: 999 });
      const { save } = stubTarget(t, adminDoc());
      const res = await passwordRoute.POST(req(`/${TARGET_ID}/password`, "POST", { body: { newPassword: "longenough" } }), ctx(TARGET_ID));
      assert.equal(res.status, 429);
      assert.match((await res.json()).error, /Too many password resets/);
      assert.equal(save!.mock.callCount(), 0);
    });
  });
});
