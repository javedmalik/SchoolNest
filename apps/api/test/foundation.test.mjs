import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "../dist/app.js";
import { readConfig } from "../dist/config/env.js";
import { createLogger } from "../dist/infrastructure/logging/logger.js";
import { normalizeError } from "../dist/common/errors/app-error.js";
import { parseInput } from "../dist/common/validation/parse-input.js";
import { z } from "zod";

const allowed = "http://localhost:3000";
const syntheticSecret = "synthetic-token-not-a-real-secret";
const config = readConfig({
  NODE_ENV: "test", API_LOG_LEVEL: "info", API_JSON_LIMIT_BYTES: "1024",
  API_CORS_ORIGINS: allowed,
});
const logs = [];
const logger = createLogger(config, { write: (line) => logs.push(line) });
let server;
let base;
let readiness = true;
before(async () => {
  server = createApp({
    config, logger,
    isHttpReady: () => {
      if (readiness === "throw") throw new Error(syntheticSecret);
      return readiness;
    },
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  if (server) await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
});

test("configuration defaults, deduplicated exact origins and production deny-by-default", () => {
  const defaults = readConfig({});
  assert.equal(defaults.port, 4000);
  assert.equal(defaults.host, "127.0.0.1");
  assert.equal(defaults.jsonLimitBytes, 102400);
  assert.deepEqual(readConfig({ API_CORS_ORIGINS: allowed + "," + allowed }).corsOrigins, [allowed]);
  assert.deepEqual(readConfig({ NODE_ENV: "production" }).corsOrigins, []);
});
test("bad configuration fails closed without exposing supplied values", () => {
  for (const env of [
    { PORT: "0" }, { PORT: "65536" }, { PORT: "123x" }, { HOST: "bad host" },
    { API_JSON_LIMIT_BYTES: "0" }, { API_CORS_ORIGINS: "*" }, { API_CORS_ORIGINS: "null" },
    { API_CORS_ORIGINS: "https://user:pass@example.com" },
    { API_CORS_ORIGINS: "http://localhost:3000/path" },
    { NODE_ENV: "production", API_CORS_ORIGINS: "http://localhost:3000" },
    { API_LOG_LEVEL: syntheticSecret },
  ]) assert.throws(() => readConfig(env), e => e.message.startsWith("Invalid API configuration:") &&
      !e.message.includes(syntheticSecret) && !e.message.includes("user:pass"));
});
test("versioned liveness response has an unspoofable unique request ID and no cache", async () => {
  const r = await fetch(base + "/api/v1/health/live", { headers: { "X-Request-Id": syntheticSecret } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("x-powered-by"), null);
  const id = r.headers.get("x-request-id");
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.notEqual(id, syntheticSecret);
  assert.deepEqual(await r.json(), {
    success: true, data: { status: "ok", service: "school-nest-api", check: "liveness" },
    meta: { requestId: id },
  });
  const second = await fetch(base + "/api/v1/health/live");
  assert.notEqual(second.headers.get("x-request-id"), id);
  await second.json();
});
test("Helmet headers and HTTP development HSTS disabled", async () => {
  const r = await fetch(base + "/health/live");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(r.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.ok(r.headers.get("content-security-policy"));
  assert.equal(r.headers.get("strict-transport-security"), null);
  await r.json();
});
test("CORS approved origin receives exact allowance without credentials", async () => {
  const r = await fetch(base + "/api/v1/health/live", { headers: { Origin: allowed } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("access-control-allow-origin"), allowed);
  assert.equal(r.headers.get("access-control-allow-credentials"), null);
  assert.match(r.headers.get("access-control-expose-headers"), /X-Request-Id/i);
  await r.json();
});
test("CORS preflight allows intended method and headers", async () => {
  const r = await fetch(base + "/api/v1/health/live", {
    method: "OPTIONS",
    headers: { Origin: allowed, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization" },
  });
  assert.equal(r.status, 204);
  assert.equal(r.headers.get("access-control-allow-origin"), allowed);
  assert.match(r.headers.get("access-control-allow-headers"), /authorization/i);
});
test("CORS rejects unapproved and null origin with a safe 403", async () => {
  for (const origin of ["https://unapproved.invalid", "null", allowed + ".invalid"]) {
    const r = await fetch(base + "/api/v1/health/live", { headers: { Origin: origin } });
    assert.equal(r.status, 403);
    assert.equal(r.headers.get("access-control-allow-origin"), null);
    assert.equal((await r.json()).error.code, "CORS_ORIGIN_DENIED");
  }
});
test("non-browser/no-origin request works without CORS headers", async () => {
  const r = await fetch(base + "/api/v1/health/live");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("access-control-allow-origin"), null);
  await r.json();
});
test("versioned unknown route has safe standard 404; legacy remains compatible", async () => {
  const r = await fetch(base + "/api/v1/missing");
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), {
    success: false, error: { code: "NOT_FOUND", message: "Resource not found." },
    meta: { requestId: r.headers.get("x-request-id") },
  });
  const legacy = await fetch(base + "/missing");
  assert.deepEqual(await legacy.json(), { error: "NOT_FOUND" });
});
test("HTTP readiness explicitly marks DB and Redis unconfigured; draining returns 503", async () => {
  const r = await fetch(base + "/api/v1/health/ready");
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.data.status, "ready");
  assert.equal(body.data.scope, "http");
  assert.deepEqual(body.data.dependencies, { database: "not_configured", redis: "not_configured" });
  readiness = false;
  try {
    const v1 = await fetch(base + "/api/v1/health/ready");
    assert.equal(v1.status, 503);
    assert.equal((await v1.json()).error.code, "SERVICE_UNAVAILABLE");
    const legacy = await fetch(base + "/health/ready");
    assert.equal(legacy.status, 503);
    assert.equal((await legacy.json()).status, "not_ready");
    const live = await fetch(base + "/health/live");
    assert.equal(live.status, 200);
    await live.json();
  } finally { readiness = true; }
});
test("invalid query yields sanitized validation error", async () => {
  const r = await fetch(base + "/api/v1/health/live?private=" + syntheticSecret);
  assert.equal(r.status, 400);
  const body = await r.json();
  assert.equal(body.error.code, "VALIDATION_ERROR");
  assert.deepEqual(body.error.details, [{ code: "unrecognized_keys" }]);
  assert.ok(!JSON.stringify(body).includes(syntheticSecret));
});
test("typed validation helper returns transformed input or bounded sanitized errors", () => {
  const schema = z.object({ count: z.coerce.number().int().min(1) });
  assert.deepEqual(parseInput(schema, { count: "2" }), { count: 2 });
  assert.throws(() => parseInput(schema, { count: syntheticSecret }), e =>
    e.code === "VALIDATION_ERROR" && !JSON.stringify(e).includes(syntheticSecret));
});
test("malformed JSON gets 400 without exposing submitted body", async () => {
  const r = await fetch(base + "/api/v1/health/live", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: '{"password":"' + syntheticSecret,
  });
  assert.equal(r.status, 400);
  const b = await r.json();
  assert.equal(b.error.code, "INVALID_JSON");
  assert.ok(!JSON.stringify(b).includes(syntheticSecret));
});
test("oversized JSON gets 413", async () => {
  const r = await fetch(base + "/api/v1/health/live", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: "x".repeat(2048) }),
  });
  assert.equal(r.status, 413);
  assert.equal((await r.json()).error.code, "PAYLOAD_TOO_LARGE");
});
test("compressed request body rejected", async () => {
  const r = await fetch(base + "/api/v1/health/live", {
    method: "POST", headers: { "Content-Type": "application/json", "Content-Encoding": "gzip" }, body: "{}",
  });
  assert.equal(r.status, 415);
  assert.equal((await r.json()).error.code, "UNSUPPORTED_MEDIA");
});
test("unexpected errors never echo secrets, arbitrary status or stack", async () => {
  readiness = "throw";
  try {
    const r = await fetch(base + "/api/v1/health/ready", { headers: { Authorization: "Bearer " + syntheticSecret } });
    assert.equal(r.status, 500);
    const body = await r.json();
    assert.equal(body.error.code, "INTERNAL_ERROR");
    assert.ok(!JSON.stringify(body).includes(syntheticSecret));
    assert.equal(normalizeError({ status: 418, message: syntheticSecret }).status, 500);
    assert.ok(logs.some(line => JSON.parse(line).code === "INTERNAL_ERROR"));
    assert.ok(logs.every(line => !line.includes(syntheticSecret)));
  } finally { readiness = true; }
});
test("production config adds HSTS and rejects unconfigured browser origins", async () => {
  const prodConfig = readConfig({ NODE_ENV: "production", API_LOG_LEVEL: "silent" });
  const listener = createApp({ config: prodConfig }).listen(0, "127.0.0.1");
  await once(listener, "listening");
  try {
    const endpoint = "http://127.0.0.1:" + listener.address().port + "/api/v1/health/live";
    const normal = await fetch(endpoint);
    assert.equal(normal.status, 200);
    assert.match(normal.headers.get("strict-transport-security"), /max-age=/);
    await normal.json();
    const rejected = await fetch(endpoint, { headers: { Origin: allowed } });
    assert.equal(rejected.status, 403);
    await rejected.json();
  } finally {
    await new Promise((resolve, reject) => listener.close(err => err ? reject(err) : resolve()));
  }
});
test("Pino defense-in-depth redacts selected sensitive fields", () => {
  const lines = [];
  const localLogger = createLogger(config, { write: line => lines.push(line) });
  localLogger.info({
    password: syntheticSecret, token: syntheticSecret, body: { secret: syntheticSecret },
    headers: { authorization: syntheticSecret, cookie: syntheticSecret },
    req: { headers: { authorization: syntheticSecret }, body: { secret: syntheticSecret } },
    err: new Error(syntheticSecret), requestId: "synthetic-request-id",
  }, "redaction_test");
  assert.equal(lines.length, 1);
  assert.ok(!lines[0].includes(syntheticSecret));
  assert.equal(JSON.parse(lines[0]).requestId, "synthetic-request-id");
});
