import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { readRedisConfig, probeJobId, createRedisClient } from "@school-nest/queue";

export const testConfig = () => readRedisConfig({
  NODE_ENV:"test", SCHOOLNEST_REDIS_HOST:"127.0.0.1", SCHOOLNEST_REDIS_PORT:"6382",
  SCHOOLNEST_REDIS_PASSWORD:process.env.SCHOOLNEST_REDIS_TEST_PASSWORD,
});
export async function waitFor(check, timeout=15000) {
  const end=Date.now()+timeout;
  while(Date.now()<end) {
    const value=await check();
    if(value) return value;
    await delay(150);
  }
  throw new Error("Timed out.");
}

export async function terminalJob(queue,id,expected) {
  return waitFor(async () => {
    const job=await queue.getJob(probeJobId(id));
    if(!job) return false;
    const state=await job.getState();
    if(state===expected) return job;
    if(["completed","failed"].includes(state)) throw new Error("Unexpected terminal state.");
    return false;
  });
}
export function safeMain(main) {
  const timer=setTimeout(()=>{ console.error("FAIL: Redis/BullMQ verification timed out."); process.exit(1); },60000);
  main().catch(()=>{console.error("FAIL: Redis/BullMQ verification. Check the dedicated local instance, password, worker and configuration.");process.exitCode=1;})
    .finally(()=>clearTimeout(timer));
}

// Docker's container bind is not the host bind. Require an explicit check of
// the actual Compose container and its sole published host mapping, not just
// an environment flag or a Redis config string. Native CI remains supported.
export function resolveDockerExecutable(platform = process.platform, env = process.env, exists = existsSync) {
  if (platform === "win32") {
    const candidates = [
      env.LOCALAPPDATA && win32.join(env.LOCALAPPDATA, "Programs", "DockerDesktop", "resources", "bin", "docker.exe"),
      env.ProgramFiles && win32.join(env.ProgramFiles, "Docker", "Docker", "resources", "bin", "docker.exe"),
    ];
    for (const candidate of candidates) {
      if (candidate && win32.isAbsolute(candidate) && exists(candidate)) return candidate;
    }
  }
  return "docker";
}

export function verifyDockerBinding(environment, port, run = execFileSync, docker = resolveDockerExecutable()) {
  const compose = fileURLToPath(new URL("../../../compose.redis.yaml", import.meta.url));
  const service = environment === "test" ? "redis-test" : "redis-dev";
  const args = ["compose", "-f", compose, "ps", "-q", service];
  const options = { encoding:"utf8", timeout:5000, windowsHide:true, stdio:["ignore","pipe","pipe"] };
  const version = run(docker, ["version","--format","{{.Server.Version}}"], options).trim();
  assert.ok(Number(version.split(".")[0]) >= 28, "Docker Engine 28+ required for loopback publishing.");
  const id = run(docker,args,options).trim();
  assert.match(id,/^[a-f0-9]{12,64}$/);
  const ports=JSON.parse(run(docker,["inspect","--format","{{json .NetworkSettings.Ports}}",id],options));
  const labels=JSON.parse(run(docker,["inspect","--format","{{json .Config.Labels}}",id],options));
  assert.equal(labels["com.docker.compose.project"],"schoolnest-redis");
  assert.equal(labels["com.docker.compose.service"],service);
  const published=Object.entries(ports).filter(([,bindings])=>Array.isArray(bindings)&&bindings.length);
  assert.deepEqual(published,[[String(port)+"/tcp",[{HostIp:"127.0.0.1",HostPort:String(port)}]]]);
}

// Guard against accidental use of a different Redis server before writing any jobs.
export async function verifyPolicy(config) {
  const expectedPort=config.environment==="test"?6382:6381;
  assert.equal(config.port,expectedPort);
  const redis=createRedisClient(config);
  try {
    await waitFor(()=>redis.status==="ready");
    assert.equal(await redis.ping(),"PONG");
    const info=await redis.info("server");
    const version=info.match(/^redis_version:(\d+)\.(\d+)/m);
    assert.ok(version && Number(version[1])>=7);
    assert.match(info,new RegExp("^tcp_port:"+expectedPort+"\\r?$","m"));
    for(const [key,expected] of [["maxmemory-policy","noeviction"],["appendonly","yes"],["appendfsync","everysec"],
      ["protected-mode","yes"],["databases","1"]]) {
      const r=await redis.config("GET",key);
      assert.equal(r[1],expected);
    }
    const bind=await redis.config("GET","bind");
    if(bind[1]==="0.0.0.0") verifyDockerBinding(config.environment,expectedPort);
    else assert.equal(bind[1],"127.0.0.1");
    const memory=await redis.config("GET","maxmemory");
    assert.ok(Number(memory[1])>0);
  } finally { redis.disconnect(); }
}
