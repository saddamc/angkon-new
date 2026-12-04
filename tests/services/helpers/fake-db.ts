/**
 * Test helpers for running order services without a database.
 *
 * `useFakeConnection()` makes `connectToDatabase()` return at once: it points
 * DATABASE_URL at a local test name (never contacted) and marks the cached
 * Mongoose connection as ready. Every model method a test needs is replaced
 * with `t.mock.method(...)`, so no query ever leaves the process.
 */
import mongoose from "mongoose";
import "../../../src/server/db/mongodb.ts"; // creates global.mongooseCache

const DB_ENV_KEYS = ["DATABASE_URL", "MONGODB_URI", "MONGODB_URL"] as const;

export function useFakeConnection(): () => void {
  const savedEnv = DB_ENV_KEYS.map((key) => [key, process.env[key]] as const);
  const cache = global.mongooseCache;
  const savedConn = cache?.conn ?? null;
  const savedReady = Object.getOwnPropertyDescriptor(mongoose.connection, "readyState");

  for (const key of DB_ENV_KEYS) delete process.env[key];
  process.env.DATABASE_URL = "mongodb://127.0.0.1:27017/angkon_test";
  if (cache) cache.conn = mongoose;
  Object.defineProperty(mongoose.connection, "readyState", { value: 1, configurable: true });

  return () => {
    for (const [key, value] of savedEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (cache) cache.conn = savedConn;
    if (savedReady) Object.defineProperty(mongoose.connection, "readyState", savedReady);
    else delete (mongoose.connection as unknown as Record<string, unknown>).readyState;
  };
}

/**
 * A stand-in for a Mongoose query: awaitable, and `.lean()`, `.select()`,
 * `.sort()`, `.limit()` and `.session()` return the same stand-in.
 */
export function query<T>(value: T) {
  const q = {
    lean: () => q,
    select: () => q,
    sort: () => q,
    limit: () => q,
    session: () => q,
    exec: () => Promise.resolve(value),
    then: <R1 = T, R2 = never>(
      onFulfilled?: ((v: T) => R1 | PromiseLike<R1>) | null,
      onRejected?: ((e: unknown) => R2 | PromiseLike<R2>) | null
    ) => Promise.resolve(value).then(onFulfilled, onRejected),
  };
  return q;
}

/** The actor every service test passes, unless a test needs other values. */
export const ACTOR = {
  user: "admin@angkon.test",
  tenantId: "angkon-main",
  ip: "127.0.0.1",
  userAgent: "node-test",
};

/** A valid 24-character ObjectId string. */
export const OBJECT_ID = "65a1b2c3d4e5f60718293a4b";
