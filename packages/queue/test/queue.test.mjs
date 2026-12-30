import { test } from "node:test";
import assert from "node:assert/strict";
import { readRedisConfig, redisOptions, createRedisReadiness, processProbe, probeJobId,
  probeCacheKey, probeJobOptions, PROBE_NAME } from "../dist/index.js";

const secret = "a".repeat(64);
const id = "e572fd15-cba4-447f-9f7b-5372343c6bc0";
const env = { SCHOOLNEST_REDIS_PASSWORD: secret };
test("local config locks prefix and default port per environment", () => {
  const dev = readRedisConfig(env);
  const test = readRedisConfig({ ...env, NODE_ENV: "test" });
  assert.equal(dev.port, 6381);
  assert.equal(test.port, 6382);
  assert.notEqual(dev.prefix, test.prefix);
  for (const bad of [
    {}, { ...env, NODE_ENV: "production" }, { ...env, SCHOOLNEST_REDIS_HOST: "remote.example" },
    { ...env, SCHOOLNEST_REDIS_PORT: "6379" }, { ...env, SCHOOLNEST_REDIS_PORT: "6382" },
    { ...env, NODE_ENV: "test", SCHOOLNEST_REDIS_PORT: "6381" },
    { ...env, SCHOOLNEST_REDIS_PORT: "65536" },
  ]) assert.throws(() => readRedisConfig(bad), e => !e.message.includes(secret));
});
test("producer and worker retry settings differ; no arbitrary ioredis key prefix", () => {
  const config = readRedisConfig(env);
  const producer = redisOptions(config, false);
  const worker = redisOptions(config, true);
  assert.equal(producer.maxRetriesPerRequest, 1);
  assert.equal(producer.enableOfflineQueue, false);
  assert.equal(producer.commandTimeout, 2000);
  assert.equal(worker.maxRetriesPerRequest, null);
  assert.equal(worker.enableOfflineQueue, true);
  assert.equal(worker.commandTimeout, undefined);
  assert.equal(worker.keyPrefix, undefined);
  assert.equal(worker.retryStrategy(100), 4000);
});
test("probe processor deterministic result and retry behavior", async () => {
  const job = { name: PROBE_NAME, id: probeJobId(id), data: { probeId: id, failAttempts: 1 }, attemptsMade: 0 };
  await assert.rejects(processProbe(job), /SYNTHETIC_RETRY/);
  const result = await processProbe({ ...job, attemptsMade: 1 });
  assert.deepEqual(result, { probeId: id, processed: true });
  assert.deepEqual(await processProbe({ ...job, attemptsMade: 2 }), result);
  assert.equal(probeJobOptions.attempts, 3);
  assert.equal(probeJobOptions.backoff.type, "exponential");
});
test("unknown or invalid jobs never process; no raw input in error", async () => {
  const good = { name: PROBE_NAME, id: probeJobId(id), data: { probeId: id, failAttempts: 0 }, attemptsMade: 0 };
  for (const bad of [
    { ...good, name: "other" }, { ...good, data: { ...good.data, secret } },
    { ...good, id: "wrong" }, { ...good, data: { probeId: id, failAttempts: 99 } },
  ]) await assert.rejects(processProbe(bad), e => e.name === "UnrecoverableError" && !e.message.includes(secret));
});
test("synthetic cache namespace isolated by environment and id validated", () => {
  const dev = readRedisConfig(env);
  const test = readRedisConfig({ ...env, NODE_ENV: "test" });
  assert.equal(probeCacheKey(dev,id), "schoolnest-dev:cache:probe:" + id);
  assert.notEqual(probeCacheKey(dev,id), probeCacheKey(test,id));
  assert.throws(() => probeCacheKey(dev,"*"));
});
test("readiness coalesces and recovers with no driver error disclosure", async () => {
  let now=0, count=0, ready=false;
  const status=createRedisReadiness(async () => { count++; if (!ready) throw new Error(secret); return true; }, () => now);
  assert.deepEqual(await Promise.all([status(),status()]), ["down","down"]);
  assert.equal(count,1);
  ready=true; now=2000;
  assert.equal(await status(),"up");
  assert.equal(count,2);
});
