import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { readRedisConfig, createProbeProducer } from "@school-nest/queue";
import { safeMain, terminalJob, waitFor, verifyPolicy } from "./helpers.mjs";

safeMain(async()=>{
  const config=readRedisConfig({...process.env,NODE_ENV:"development"});
  await verifyPolicy(config);
  const producer=createProbeProducer(config);
  const id=randomUUID();
  try {
    await producer.queue.waitUntilReady();
    await waitFor(async()=>{try{await producer.add({probeId:id,failAttempts:0});return true;}catch{return false;}});
    const job=await terminalJob(producer.queue,id,"completed");
    assert.deepEqual(job.returnvalue,{probeId:id,processed:true});
    console.log("PASS: development worker processed synthetic probe");
  } finally {await producer.close();}
});
