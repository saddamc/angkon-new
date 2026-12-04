/**
 * Customer order access and sessions (audit H-1, H-2):
 * - an order is reachable through the payment pages/APIs by its linked account,
 *   or by an account whose email matches AND is verified;
 * - a customer session carries a version; changing the password or verifying
 *   the email bumps it, so sessions issued before (for example by whoever typed
 *   the email at checkout or registration) stop working;
 * - checkout never signs in an account it has just created for an unverified
 *   email.
 * Models are stubbed; nothing contacts a database.
 */
import crypto from "node:crypto";
import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest, NextResponse } from "next/server";
import { User } from "../../src/models/User.ts";
import { RateLimitBucket } from "../../src/models/RateLimitBucket.ts";
import {
  AUTH_COOKIE_NAME,
  createAuthToken,
  hashToken,
  resolveSessionUserId,
} from "../../src/server/auth/auth.ts";
import {
  assertOrderOwnership,
  customerOwnsOrder,
} from "../../src/server/payments/services/customer-auth.ts";
import { withCustomerRoute } from "../../src/server/http/with-customer-route.ts";
import { checkoutSessionUser } from "../../src/server/orders/services/order-create.service.ts";
import * as verifyRoute from "../../src/app/api/auth/verify/route.ts";
import * as resetPasswordRoute from "../../src/app/api/auth/reset-password/route.ts";
import * as setPasswordRoute from "../../src/app/api/auth/set-password/route.ts";
import { getJwtSecret } from "../../src/server/env/index.ts";
import { OBJECT_ID, query, useFakeConnection } from "./helpers/fake-db.ts";

const USER_ID = OBJECT_ID;
const EMAIL = "victim@example.com";

type UserDoc = Record<string, any>;

function userDoc(extra: Record<string, unknown> = {}): UserDoc {
  const doc: UserDoc = {
    _id: USER_ID,
    name: "Customer",
    email: EMAIL,
    role: "customer",
    emailVerified: false,
    sessionVersion: 0,
    password: "",
    ...extra,
  };
  doc.save = async () => doc;
  return doc;
}

/** `User.findById(id)` and `User.findOne(...)` return `doc` (or null for other ids). */
function useUser(t: { mock: { method: Function } }, doc: UserDoc | null) {
  t.mock.method(User, "findById", (id: string) => query(doc && String(id) === String(doc._id) ? doc : null));
  t.mock.method(User, "findOne", () => query(doc));
}

function stubRateLimit(t: { mock: { method: Function } }) {
  t.mock.method(RateLimitBucket, "findOneAndUpdate", () => query({ count: 1 }));
  t.mock.method(RateLimitBucket, "findOne", () => query(null));
}

function tokenFor(doc: UserDoc, sessionVersion?: number) {
  return createAuthToken({
    id: String(doc._id),
    email: doc.email,
    name: doc.name,
    role: "customer",
    sessionVersion,
  });
}

function withCookie(url: string, token: string, init: RequestInit = {}) {
  return new NextRequest(url, {
    ...init,
    headers: { ...(init.headers as Record<string, string>), cookie: `${AUTH_COOKIE_NAME}=${token}` },
  });
}

/** The session token a response sets, or null. */
function sessionCookieOf(res: Response): string | null {
  const header = res.headers.get("set-cookie") || "";
  const match = header.match(new RegExp(`${AUTH_COOKIE_NAME}=([^;]+)`));
  return match ? match[1] : null;
}

describe("customer order access and sessions", () => {
  let restoreConnection: () => void;
  beforeEach(() => {
    restoreConnection = useFakeConnection();
  });
  afterEach(() => restoreConnection());

  describe("order ownership (H-1)", () => {
    const order = { userId: undefined, customer: { email: EMAIL } } as never;

    test("the account the order is linked to owns it", async (t) => {
      useUser(t, null);
      await assertOrderOwnership({ userId: USER_ID, customer: { email: "x@y.z" } } as never, USER_ID);
    });

    test("a verified account with the order's email owns it", async (t) => {
      useUser(t, userDoc({ emailVerified: true }));
      await assertOrderOwnership(order, USER_ID);
    });

    test("an unverified account with the order's email does not own it", async (t) => {
      useUser(t, userDoc({ emailVerified: false }));
      await assert.rejects(assertOrderOwnership(order, USER_ID), (err: any) => {
        assert.equal(err.code, "ORDER_FORBIDDEN");
        assert.equal(err.statusCode, 403);
        return true;
      });
    });

    test("customerOwnsOrder is false for an unverified email match", async (t) => {
      useUser(t, userDoc({ emailVerified: false }));
      assert.equal(await customerOwnsOrder(order, USER_ID), false);
    });
  });

  describe("session versions", () => {
    test("a token with the account's current version is accepted", async (t) => {
      const doc = userDoc({ sessionVersion: 2 });
      useUser(t, doc);
      const req = withCookie("http://localhost/api/x", tokenFor(doc, 2));
      assert.equal(await resolveSessionUserId(req), USER_ID);
    });

    test("a token with an older version is refused", async (t) => {
      const doc = userDoc({ sessionVersion: 3 });
      useUser(t, doc);
      const req = withCookie("http://localhost/api/x", tokenFor(doc, 2));
      assert.equal(await resolveSessionUserId(req), null);
    });

    test("a token for a deleted account is refused", async (t) => {
      useUser(t, null);
      const req = withCookie("http://localhost/api/x", tokenFor(userDoc(), 0));
      assert.equal(await resolveSessionUserId(req), null);
    });

    test("a token issued before versions existed still works for a verified account", async (t) => {
      const doc = userDoc({ emailVerified: true, sessionVersion: undefined });
      useUser(t, doc);
      const legacy = legacyToken(doc);
      assert.equal(await resolveSessionUserId(withCookie("http://localhost/api/x", legacy)), USER_ID);
    });

    test("a token issued before versions existed is refused for an unverified account", async (t) => {
      const doc = userDoc({ emailVerified: false, sessionVersion: undefined });
      useUser(t, doc);
      const legacy = legacyToken(doc);
      assert.equal(await resolveSessionUserId(withCookie("http://localhost/api/x", legacy)), null);
    });

    test("withCustomerRoute requireAuth refuses an outdated session", async (t) => {
      const doc = userDoc({ sessionVersion: 1 });
      useUser(t, doc);
      const handler = withCustomerRoute(async () => NextResponse.json({ ok: true }), { requireAuth: true });
      const res = await handler(withCookie("http://localhost/api/account/profile", tokenFor(doc, 0)));
      assert.equal(res.status, 401);
    });
  });

  describe("events that end older sessions", () => {
    test("verifying the email bumps the version and signs in with the new one", async (t) => {
      const doc = userDoc({ emailVerified: false, sessionVersion: 0 });
      useUser(t, doc);
      stubRateLimit(t);
      const raw = "r".repeat(32);
      const res = await verifyRoute.GET(new NextRequest(`http://localhost/api/auth/verify?token=${raw}`));
      assert.equal(doc.emailVerified, true);
      assert.equal(doc.sessionVersion, 1);
      const issued = sessionCookieOf(res);
      assert.ok(issued, "a new session cookie is set");
      assert.equal(await resolveSessionUserId(withCookie("http://localhost/api/x", issued!)), USER_ID);
      assert.equal(
        await resolveSessionUserId(withCookie("http://localhost/api/x", tokenFor(doc, 0))),
        null,
        "the session from before verification no longer works"
      );
    });

    test("resetting the password bumps the version", async (t) => {
      const doc = userDoc({ emailVerified: true, sessionVersion: 4, resetTokenHash: hashToken("s".repeat(32)) });
      useUser(t, doc);
      stubRateLimit(t);
      const res = await resetPasswordRoute.POST(
        new NextRequest("http://localhost/api/auth/reset-password", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token: "s".repeat(32), password: "newPassw0rd" }),
        })
      );
      assert.equal(res.status, 200);
      assert.equal(doc.sessionVersion, 5);
      const issued = sessionCookieOf(res);
      assert.ok(issued);
      assert.equal(await resolveSessionUserId(withCookie("http://localhost/api/x", issued!)), USER_ID);
    });

    test("changing the password bumps the version and keeps the caller signed in", async (t) => {
      const doc = userDoc({ emailVerified: true, sessionVersion: 0, password: "" });
      useUser(t, doc);
      stubRateLimit(t);
      const res = await setPasswordRoute.POST(
        withCookie("http://localhost/api/auth/set-password", tokenFor(doc, 0), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ password: "newPassw0rd" }),
        })
      );
      assert.equal(res.status, 200);
      assert.equal(doc.sessionVersion, 1);
      const issued = sessionCookieOf(res);
      assert.ok(issued, "the caller gets a fresh session cookie");
      assert.equal(await resolveSessionUserId(withCookie("http://localhost/api/x", issued!)), USER_ID);
    });
  });

  describe("checkout sessions (H-2)", () => {
    const user = userDoc() as never;
    test("an account created at checkout is not signed in", () => {
      assert.equal(checkoutSessionUser({ status: "created", user }, EMAIL), null);
    });
    test("an existing account is not signed in by checkout", () => {
      assert.equal(checkoutSessionUser({ status: "existing", user }, EMAIL), null);
    });
    test("a signed-in customer keeps their session", () => {
      assert.equal(checkoutSessionUser({ status: "signed_in", user }, EMAIL), user);
    });
    test("a signed-in customer ordering for another email is not re-signed", () => {
      assert.equal(checkoutSessionUser({ status: "signed_in", user }, "other@example.com"), null);
    });
  });
});

/** A token in the format used before session versions existed (no `sv`). */
function legacyToken(doc: UserDoc): string {
  const b64 = (s: string) =>
    Buffer.from(s).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  const header = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64(
    JSON.stringify({ sub: String(doc._id), email: doc.email, name: doc.name, role: "customer", iat: now, exp: now + 3600 })
  );
  const secret = getJwtSecret();
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${header}.${payload}`)
    .digest("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  return `${header}.${payload}.${sig}`;
}

