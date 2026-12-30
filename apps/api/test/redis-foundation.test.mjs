import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "../dist/app.js";
import { readConfig } from "../dist/config/env.js";

test("Redis is required for readiness, liveness survives outage, and dependency recovery is reflected", async () => {
  let database = "up", redis = "up";
  const listener = createApp({ config: readConfig({ NODE_ENV:"test", API_LOG_LEVEL:"silent" }),
    databaseStatus: async () => database, redisStatus: async () => redis }).listen(0,"127.0.0.1");
  await once(listener,"listening");
  const base="http://127.0.0.1:"+listener.address().port;
  try {
    let r=await fetch(base+"/health/ready");
    assert.equal(r.status,200);
    assert.deepEqual((await r.json()).dependencies,{database:"up",redis:"up"});
    redis="down";
    r=await fetch(base+"/health/ready");
    assert.equal(r.status,503);
    assert.equal((await r.json()).dependencies.redis,"down");
    r=await fetch(base+"/api/v1/health/ready");
    assert.equal(r.status,503);
    assert.equal((await r.json()).error.code,"SERVICE_UNAVAILABLE");
    r=await fetch(base+"/health/live");
    assert.equal(r.status,200); await r.json();
    redis="up"; database="down";
    r=await fetch(base+"/health/ready");
    assert.equal(r.status,503); await r.json();
    database="up";
    r=await fetch(base+"/api/v1/health/ready");
    assert.equal(r.status,200);
    assert.equal((await r.json()).data.scope,"http_database_redis");
  } finally { await new Promise((resolve,reject)=>listener.close(e=>e?reject(e):resolve())); }
});
