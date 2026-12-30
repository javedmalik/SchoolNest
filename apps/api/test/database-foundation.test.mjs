import { URL } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readLocalDatabaseConfig } from "../dist/infrastructure/database/database-config.js";
import { createDatabaseReadiness } from "../dist/infrastructure/database/readiness.js";
import { createApp } from "../dist/app.js";
import { readConfig } from "../dist/config/env.js";

test("API runtime derives fixed roles and databases; rejects production and remote hosts", () => {
  const env = { SCHOOLNEST_DB_PASSWORD: "synthetic-secret" };
  assert.equal(readLocalDatabaseConfig(env).user, "schoolnest_dev_app");
  assert.equal(readLocalDatabaseConfig(env).database, "schoolnest_dev");
  assert.equal(readLocalDatabaseConfig({ ...env, NODE_ENV: "test" }).user, "schoolnest_test_app");
  assert.equal(readLocalDatabaseConfig({ ...env, NODE_ENV: "test" }).database, "schoolnest_test");
  for (const bad of [{}, { ...env, NODE_ENV: "production" }, { ...env, SCHOOLNEST_DB_HOST: "remote.invalid" },
    { ...env, SCHOOLNEST_DB_PORT: "0" }, { ...env, SCHOOLNEST_DB_PASSWORD: "" }]) {
    assert.throws(() => readLocalDatabaseConfig(bad), e => !e.message.includes("synthetic-secret"));
  }
});
test("readiness coalesces concurrent calls and recovers after cache expiry", async () => {
  let calls = 0;
  let now = 0;
  let ok = false;
  const probe = createDatabaseReadiness(async () => { calls++; return ok; }, () => now);
  assert.deepEqual(await Promise.all([probe(), probe(), probe()]), ["down","down","down"]);
  assert.equal(calls, 1);
  ok = true; now = 1999;
  assert.equal(await probe(), "down");
  now = 2000;
  assert.equal(await probe(), "up");
  assert.equal(calls, 2);
});
test("failed probe returns down without error disclosure", async () => {
  const probe = createDatabaseReadiness(async () => { throw new Error("synthetic-secret"); });
  assert.equal(await probe(), "down");
});
test("database readiness is required, liveness survives database failure, recovery returns 200", async () => {
  let database = "up";
  let httpReady = true;
  const listener = createApp({
    config: readConfig({ NODE_ENV: "test", API_LOG_LEVEL: "silent" }),
    databaseStatus: async () => database, isHttpReady: () => httpReady,
  }).listen(0,"127.0.0.1");
  await once(listener,"listening");
  const base = "http://127.0.0.1:" + listener.address().port;
  try {
    let r = await fetch(base + "/health/ready");
    assert.equal(r.status,200);
    assert.deepEqual((await r.json()).dependencies,{database:"up",redis:"not_configured"});
    database = "down";
    r = await fetch(base + "/health/ready");
    assert.equal(r.status,503);
    assert.equal((await r.json()).dependencies.database,"down");
    r = await fetch(base + "/api/v1/health/ready");
    assert.equal(r.status,503);
    assert.equal((await r.json()).error.code,"SERVICE_UNAVAILABLE");
    r = await fetch(base + "/health/live");
    assert.equal(r.status,200);
    await r.json();
    database = "up";
    r = await fetch(base + "/api/v1/health/ready");
    assert.equal(r.status,200);
    assert.equal((await r.json()).data.scope,"http_database");
    httpReady = false;
    r = await fetch(base + "/health/ready");
    assert.equal(r.status,503);
    await r.json();
  } finally { await new Promise((resolve,reject) => listener.close(e => e ? reject(e) : resolve())); }
});
test("migration target is fixed and URL safely encodes special credentials", async () => {
  const { selectTarget, migrationUrl } = await import("../scripts/db-local.mjs");
  const config = { host: "::1", port: "5432", passwords: {
    SCHOOLNEST_TEST_MIGRATOR_PASSWORD: "a%20#:@ ?/b",
    SCHOOLNEST_DEV_APP_PASSWORD: "synthetic-app",
  } };
  const c = selectTarget("test","migrator",config);
  assert.equal(c.user,"schoolnest_test_migrator");
  const url = new URL(migrationUrl(c));
  assert.equal(decodeURIComponent(url.password),"a%20#:@ ?/b");
  assert.equal(url.hostname,"[::1]");
  assert.equal(url.pathname,"/schoolnest_test");
  assert.equal(url.searchParams.get("schema"),"schoolnest");
  assert.equal(selectTarget("dev","app",config).user,"schoolnest_dev_app");
  assert.throws(() => selectTarget("prod","migrator",config));
});
