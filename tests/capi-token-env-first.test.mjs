import test from "node:test";
import assert from "node:assert/strict";
import { normalizePixelSettings } from "../src/server/meta/pixel/settings.ts";
import { encryptTokenString } from "../src/server/security/token-encryption.ts";

/* A new token set in Coolify must win over the old one saved in the database. */

const ENV = "META_CAPI_ACCESS_TOKEN";

function withEnvToken(value, run) {
  const before = process.env[ENV];
  if (value === undefined) delete process.env[ENV];
  else process.env[ENV] = value;
  try {
    return run();
  } finally {
    if (before === undefined) delete process.env[ENV];
    else process.env[ENV] = before;
  }
}

const saved = () => ({ pixelId: "123456789", capiAccessToken: encryptTokenString("EAAoldSavedToken") });

test("the environment token wins over the saved token", () => {
  const out = withEnvToken("EAAnewEnvToken", () => normalizePixelSettings(saved()));
  assert.equal(out.capiAccessToken, "EAAnewEnvToken");
});

test("the saved token is used when the environment has none", () => {
  for (const empty of [undefined, "", "   "]) {
    const out = withEnvToken(empty, () => normalizePixelSettings(saved()));
    assert.equal(out.capiAccessToken, "EAAoldSavedToken");
  }
});
