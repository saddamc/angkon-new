import test from "node:test";
import assert from "node:assert/strict";
import { getServerConfig, resolveDeploymentInfo } from "../src/server/env/config";
import { GET } from "../src/app/api/health/route";

// /api/health must say which build answers, so a second app or a stale container
// claiming the same domain is visible at a glance (see the 2026-12-04 incident:
// two Coolify apps both routed angkon.net and the older one kept the traffic).

test("Coolify app ID and commit are reported, shortened", () => {
  const info = resolveDeploymentInfo({
    COOLIFY_RESOURCE_UUID: "yvtek8k8bfkyz1fwxof9uaah",
    SOURCE_COMMIT: "d135bd7f2f182a0383d44c878257d84331110224",
  });
  assert.deepEqual(info, { appId: "yvtek8k8", commit: "d135bd7" });
});

test("GIT_COMMIT_SHA is the fallback commit source", () => {
  const info = resolveDeploymentInfo({ GIT_COMMIT_SHA: "4BADB3DC99969507F5754E4F36BD3FE7BB199C7D" });
  assert.deepEqual(info, { appId: null, commit: "4badb3d" });
});

test("nothing set (local development) reports nulls, not guesses", () => {
  assert.deepEqual(resolveDeploymentInfo({}), { appId: null, commit: null });
});

test("a non-hex commit such as a placeholder is not shown as a commit", () => {
  for (const placeholder of ["unknown", "HEAD", "main", "abc"]) {
    assert.equal(resolveDeploymentInfo({ SOURCE_COMMIT: placeholder }).commit, null, placeholder);
  }
});

test("a value with anything but [a-z0-9] is not reported", () => {
  const info = resolveDeploymentInfo({
    COOLIFY_RESOURCE_UUID: "abc<script>",
    SOURCE_COMMIT: "d135bd7 && rm -rf /",
  });
  assert.deepEqual(info, { appId: null, commit: null });
});

test("getServerConfig exposes the same deployment info", () => {
  const config = getServerConfig({
    NODE_ENV: "test",
    COOLIFY_RESOURCE_UUID: "kcsmh1jrrqja292aagu0zz6s",
    SOURCE_COMMIT: "4badb3dc99969507f5754e4f36bd3fe7bb199c7d",
  });
  assert.deepEqual(config.deployment, { appId: "kcsmh1jr", commit: "4badb3d" });
});

test("GET /api/health returns deployment with appId, commit and a recent startedAt", async (t) => {
  const saved = {
    COOLIFY_RESOURCE_UUID: process.env.COOLIFY_RESOURCE_UUID,
    SOURCE_COMMIT: process.env.SOURCE_COMMIT,
  };
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.COOLIFY_RESOURCE_UUID = "yvtek8k8bfkyz1fwxof9uaah";
  process.env.SOURCE_COMMIT = "d135bd7f2f182a0383d44c878257d84331110224";

  const res = await GET(new Request("http://localhost:3000/api/health"));
  assert.equal(res.status, 200);
  const body = await res.json();

  assert.equal(body.status, "ok");
  assert.equal(body.deployment.appId, "yvtek8k8");
  assert.equal(body.deployment.commit, "d135bd7");
  const startedAt = Date.parse(body.deployment.startedAt);
  assert.ok(Number.isFinite(startedAt), "startedAt must be an ISO date");
  const expected = Date.now() - body.uptime * 1000;
  assert.ok(Math.abs(startedAt - expected) < 5000, "startedAt must equal now minus uptime");
  assert.equal(res.headers.get("cache-control"), "no-store, max-age=0");
});
