import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveDockerExecutable, verifyDockerBinding } from "../scripts/helpers.mjs";

function fakeDocker({version="28.0.0",host="127.0.0.1",port="6382",service="redis-test",project="schoolnest-redis",extra=false}={}) {
  return (program,args) => {
    assert.equal(program,"docker");
    if(args[0]==="version") return version;
    if(args[0]==="compose") return "a".repeat(64)+"\n";
    if(args[2].includes("Labels")) return JSON.stringify({"com.docker.compose.project":project,"com.docker.compose.service":service});
    const mapping={"6382/tcp":[{HostIp:host,HostPort:port}]};
    if(extra) mapping["6379/tcp"]=[{HostIp:"0.0.0.0",HostPort:"6379"}];
    return JSON.stringify(mapping);
  };
}

test("Docker loopback binding accepts dedicated project/service and port",()=>{
  assert.doesNotThrow(()=>verifyDockerBinding("test",6382,fakeDocker(),"docker"));
});
test("Docker loopback guard rejects public port, wrong container, old engine or additional publication",()=>{
  for(const options of [{host:"0.0.0.0"},{port:"6379"},{project:"other"},{service:"redis-dev"},{version:"27.5.0"},{extra:true}]) {
    assert.throws(()=>verifyDockerBinding("test",6382,fakeDocker(options),"docker"));
  }
});

test("Docker executable resolves Windows per-user and all-users installs, and falls back safely",()=>{
  const env={LOCALAPPDATA:"C:\\Users\\javed\\AppData\\Local",ProgramFiles:"C:\\Program Files"};
  const perUser=env.LOCALAPPDATA+"\\Programs\\DockerDesktop\\resources\\bin\\docker.exe";
  const allUsers=env.ProgramFiles+"\\Docker\\Docker\\resources\\bin\\docker.exe";
  assert.equal(resolveDockerExecutable("win32",env,p=>p===perUser),perUser);
  assert.equal(resolveDockerExecutable("win32",env,p=>p===allUsers),allUsers);
  assert.equal(resolveDockerExecutable("win32",env,()=>false),"docker");
  assert.equal(resolveDockerExecutable("linux",env,()=>true),"docker");
});
