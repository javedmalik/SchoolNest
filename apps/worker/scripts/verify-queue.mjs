import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createProbeProducer, createProbeWorker, probeJobId } from "@school-nest/queue";
import { testConfig, safeMain, terminalJob, waitFor, verifyPolicy } from "./helpers.mjs";

safeMain(async () => {
  const config=testConfig();
  await verifyPolicy(config);
  const producer=createProbeProducer(config);
  const worker=createProbeWorker(config);
  let workerError=false;
  void worker.run().catch(()=>{workerError=true;});
  const ready=worker.waitUntilReady();
  const queueReady=producer.queue.waitUntilReady();
  try {
    await Promise.all([ready,queueReady]);
    const first=randomUUID(), retry=randomUUID(), fail=randomUUID();
    await waitFor(async()=>{try{await producer.add({probeId:first,failAttempts:0});return true;}catch{return false;}});
    const a=await terminalJob(producer.queue,first,"completed");
    assert.deepEqual(a.returnvalue,{probeId:first,processed:true});
    assert.equal(a.attemptsMade,1);
    console.log("PASS: producer → worker → completed job");
    await producer.add({probeId:first,failAttempts:0});
    const b=await terminalJob(producer.queue,first,"completed");
    assert.equal(b.id,probeJobId(first)); assert.equal(b.attemptsMade,1);
    assert.equal(b.finishedOn,a.finishedOn);
    console.log("PASS: duplicate job ID suppressed while retained");
    await producer.add({probeId:retry,failAttempts:1});
    const c=await terminalJob(producer.queue,retry,"completed");
    assert.equal(c.attemptsMade,2);
    assert.deepEqual(c.returnvalue,{probeId:retry,processed:true});
    console.log("PASS: retry and exponential backoff configuration");
    await producer.add({probeId:fail,failAttempts:3});
    const d=await terminalJob(producer.queue,fail,"failed");
    assert.equal(d.attemptsMade,3);
    assert.equal(d.failedReason,"SYNTHETIC_RETRY");
    assert.equal(workerError,false);
    console.log("PASS: exhausted attempts retained as failed job");
  } finally {
    await worker.close();
    await producer.close();
  }
  console.log("PASS: worker/producer graceful close");
  console.log("PASS: Phase 01D BullMQ test foundation");
});
