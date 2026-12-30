import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRedisClient, createProbeCache, probeCacheKey } from "@school-nest/queue";
import { testConfig, safeMain, waitFor, verifyPolicy } from "./helpers.mjs";

safeMain(async () => {
  const config=testConfig();
  await verifyPolicy(config);
  console.log("PASS: dedicated test Redis 7+ identity and authenticated PING");
  console.log("PASS: persistence, bounded memory, noeviction, loopback and one logical database");
  const redis=createRedisClient(config);
  const cache=createProbeCache(redis,config), id=randomUUID();
  try {
    await waitFor(()=>redis.status==="ready");
    assert.equal(await redis.ping(),"PONG");
    for(const password of ["", "0".repeat(64)===config.password ? "1".repeat(64) : "0".repeat(64)]) {
      // Observe authentication rejection, never count a network error as a denied login.
      // Use an explicitly managed raw connection from the shared factory.
      const bad=createRedisClient({...config,password});
      let denied=false;
      const onError=(e)=>{ if(/NOAUTH|WRONGPASS|invalid username-password pair/i.test(e.message)) denied=true; };
      bad.on("error",onError);
      try {
        await waitFor(()=>denied,5000);
        assert.equal(denied,true);
      } finally { bad.disconnect(); }
    }
    console.log("PASS: no password and wrong password rejected");
    await cache.put(id);
    assert.equal(await cache.get(id),"ok");
    const ttl=await redis.ttl(probeCacheKey(config,id));
    assert.ok(ttl>0 && ttl<=30);
    await cache.remove(id);
    assert.equal(await cache.get(id),null);
    console.log("PASS: namespaced synthetic cache write/read/TTL/delete");
    console.log("PASS: Phase 01D Redis test foundation");
  } finally { redis.disconnect(); }
});
