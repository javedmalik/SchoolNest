// Local synthetic benchmark, independent of DB, Redis, network and .env.
// Measurements are indicative, not production certification. No input,
// PHC, digest, salt, credential or raw native error appears in output.
import { randomBytes } from "node:crypto";
import { availableParallelism } from "node:os";
import { performance } from "node:perf_hooks";
import {
  hashPassword, verifyPassword, PASSWORD_PROFILE, MAX_CONCURRENT_PASSWORD_OPERATIONS,
} from "../src/modules/authentication/password-hashing.ts";

const iterations=10;
const sample="School Nest synthetic benchmark "+randomBytes(24).toString("hex");
const mib=n=>Math.round(n/1024/1024*10)/10;
const round=n=>Math.round(n*10)/10;
function report(values) {
  const sorted=[...values].sort((a,b)=>a-b);
  const percentile=p=>sorted[Math.ceil(p*sorted.length)-1];
  return {samples:values.length,minMs:round(sorted[0]),p50Ms:round(percentile(.5)),
    p95Ms:round(percentile(.95)),maxMs:round(sorted.at(-1))};
}
async function timed(operation) {
  const start=performance.now();
  await operation();
  return performance.now()-start;
}
let timer;
try {
  const initialRss=process.memoryUsage().rss;
  let peakRss=initialRss;
  timer=setInterval(()=>{peakRss=Math.max(peakRss,process.memoryUsage().rss);},10);
  // Warm up native code, buffer allocator and thread pool.
  const seed=await hashPassword(sample);
  if(!await verifyPassword(sample,seed)) throw new Error("Synthetic verification failed.");
  const check=async()=>{if(!await verifyPassword(sample,seed)) throw new Error("Synthetic verification failed.");};
  const serialHash=[],serialVerify=[],pairLatency=[];
  for(let i=0;i<iterations;i++) {
    serialHash.push(await timed(()=>hashPassword(sample)));
    serialVerify.push(await timed(check));
  }
  const pairStart=performance.now();
  for(let i=0;i<iterations;i++) pairLatency.push(await timed(()=>Promise.all([hashPassword(sample),check()])));
  const pairElapsed=performance.now()-pairStart;
  peakRss=Math.max(peakRss,process.memoryUsage().rss);
  console.log(JSON.stringify({
    environment:{node:process.version,openssl:process.versions.openssl,platform:process.platform,arch:process.arch,
      availableParallelism:availableParallelism()},
    profile:PASSWORD_PROFILE,concurrencyLimit:MAX_CONCURRENT_PASSWORD_OPERATIONS,
    sequentialHash:report(serialHash),sequentialVerify:report(serialVerify),
    concurrentHashAndVerifyPair:report(pairLatency),pairedOperationsPerSecond:round(iterations*2/(pairElapsed/1000)),
    rssMiB:{initial:mib(initialRss),sampledPeak:mib(peakRss),processHighWaterMark:round(process.resourceUsage().maxRSS/1024)},
    note:"Synthetic benchmark only; paired latency is completion time for both operations. RSS is process-wide. No database accessed.",
  },null,2));
  console.log("PASS: Argon2id synthetic benchmark completed");
} catch {
  console.error("FAIL: Argon2id benchmark. Check supported Node version, crypto availability and resources.");
  process.exitCode=1;
} finally { if(timer) clearInterval(timer); }
