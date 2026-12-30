import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";

test("worker missing credentials fails closed without leaking other secrets", () => {
  const env = { ...process.env, NODE_ENV:"development", SCHOOLNEST_REDIS_PASSWORD:"synthetic-invalid-secret" };
  const r = spawnSync(process.execPath, [fileURLToPath(new URL("../dist/server.js", import.meta.url))],
    { env, encoding:"utf8", timeout:10000 });
  assert.equal(r.status,1);
  assert.match(r.stderr,/Invalid local worker configuration/);
  assert.ok(!r.stderr.includes("synthetic-invalid-secret"));
});
