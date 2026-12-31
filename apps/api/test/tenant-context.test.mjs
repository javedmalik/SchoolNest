import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import express from "express";
import { createTenantBoundary, isCanonicalTenantId } from "../dist/common/tenancy/tenant-context.js";
import { createTenantTransactionRunner } from "../dist/infrastructure/database/tenant-transaction.js";
import { AppError } from "../dist/common/errors/app-error.js";
import { requestContext } from "../dist/common/middleware/request-context.js";
import { errorHandler } from "../dist/common/middleware/error-handler.js";
import { sendSuccess } from "../dist/common/responses/api-response.js";
import { createLogger } from "../dist/infrastructure/logging/logger.js";
import { readConfig } from "../dist/config/env.js";
import { createApp } from "../dist/app.js";

const A="aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa", B="bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb";
const U="cccccccc-3333-4333-8333-cccccccccccc";
const valid=(actorId,schoolId)=>({actorId,schoolId,membershipActive:true,schoolActive:true});
const authority={authenticate:async()=>({actorId:U}),resolveMembership:async(actor,school)=>valid(actor,school)};
function request(school=A) {
  return {req:{rawHeaders:["X-School-Id",school],aborted:false},res:new EventEmitter()};
}
async function invoke(boundary,req,res) {
  await new Promise((resolve,reject)=>boundary.middleware(req,res,error=>error?reject(error):resolve()));
}
async function authorized(boundary,school=A) {
  const pair=request(school); await invoke(boundary,pair.req,pair.res); return pair;
}
function code(expected) { return error => error instanceof AppError && error.code===expected; }

test("canonical selectors reject missing, uppercase, whitespace, newline, arrays and SQL text",()=>{
  assert.ok(isCanonicalTenantId(A));
  for(const bad of [null,undefined,A.toUpperCase()," "+A,A+"\n",[A],A+";SELECT 1",A+","+B])
    assert.equal(isCanonicalTenantId(bad),false);
});

test("authentication precedes selector parsing and membership and never trusts a claimed user",async()=>{
  let membershipCalls=0;
  const boundary=createTenantBoundary({authenticate:async()=>null,resolveMembership:async()=>{membershipCalls++;return valid(U,A);}});
  const {req,res}=request("invalid");
  req.user={actorId:U}; req.tenant={schoolId:A}; req.headers={"x-user-id":U};
  await assert.rejects(invoke(boundary,req,res),code("AUTHENTICATION_REQUIRED"));
  assert.equal(membershipCalls,0);
  assert.throws(()=>boundary.requireScope(req),code("TENANT_ACCESS_DENIED"));
});

test("missing, duplicate and comma-joined X-School-Id selectors fail before membership",async()=>{
  for(const rawHeaders of [[],["X-School-Id",A,"x-school-id",A],["X-School-Id",A+","+B],["X-School-Id","invalid"]]){
    let calls=0;
    const boundary=createTenantBoundary({...authority,resolveMembership:async()=>{calls++;return valid(U,A);}});
    const {req,res}=request(); req.rawHeaders=rawHeaders;
    await assert.rejects(invoke(boundary,req,res),code("INVALID_TENANT_SELECTOR"));
    assert.equal(calls,0);
  }
});

test("membership must match actor and school and both active flags exactly; authority failures are sanitized",async()=>{
  for(const decision of [null,{...valid(U,A),schoolId:B},{...valid(U,A),actorId:B},
    {...valid(U,A),membershipActive:false},{...valid(U,A),schoolActive:false},{...valid(U,A),membershipActive:"true"}]){
    const boundary=createTenantBoundary({...authority,resolveMembership:async()=>decision});
    const {req,res}=request();
    await assert.rejects(invoke(boundary,req,res),code("TENANT_ACCESS_DENIED"));
  }
  for(const dependency of ["authenticate","resolveMembership"]){
    const boundary=createTenantBoundary({...authority,[dependency]:async()=>{throw new Error("synthetic-secret");}});
    const {req,res}=request();
    await assert.rejects(invoke(boundary,req,res),e=>code("TENANT_AUTHORITY_UNAVAILABLE")(e)&&!e.message.includes("synthetic-secret"));
  }
});

test("request scopes are immutable, independent, unavailable to other boundaries, and cleared on completion",async()=>{
  const boundary=createTenantBoundary(authority);
  const [{req:a,res:ra},{req:b,res:rb}]=await Promise.all([authorized(boundary,A),authorized(boundary,B)]);
  assert.deepEqual(boundary.requireScope(a),{actorId:U,schoolId:A});
  assert.deepEqual(boundary.requireScope(b),{actorId:U,schoolId:B});
  assert.ok(Object.isFrozen(boundary.requireScope(a)));
  assert.throws(()=>createTenantBoundary(authority).requireScope(a),code("TENANT_ACCESS_DENIED"));
  ra.emit("finish");
  assert.throws(()=>boundary.requireScope(a),code("TENANT_ACCESS_DENIED"));
  assert.equal(boundary.requireScope(b).schoolId,B);
  rb.emit("close");
  assert.throws(()=>boundary.requireScope(b),code("TENANT_ACCESS_DENIED"));
});

test("duplicate authorization and disconnected pending authority cannot issue a scope",async()=>{
  const boundary=createTenantBoundary(authority);
  const {req,res}=await authorized(boundary);
  await assert.rejects(invoke(boundary,req,res),code("TENANT_ACCESS_DENIED"));
  assert.throws(()=>boundary.requireScope(req),code("TENANT_ACCESS_DENIED"));
  let release;
  const waiting=createTenantBoundary({...authority,resolveMembership:()=>new Promise(resolve=>{release=resolve;})});
  const pending=request();
  const promise=invoke(waiting,pending.req,pending.res);
  await Promise.resolve();
  pending.res.emit("close");
  release(valid(U,A));
  await assert.rejects(promise,code("TENANT_ACCESS_DENIED"));
});

async function serve(app,work) {
  const server=app.listen(0,"127.0.0.1"); await once(server,"listening");
  try { await work("http://127.0.0.1:"+server.address().port); }
  finally { server.closeAllConnections(); await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve())); }
}
test("isolated Express router uses safe 401/400/403/503 envelopes and only trusted membership gives success",async()=>{
  const app=express();
  const logger=createLogger(readConfig({NODE_ENV:"test",API_LOG_LEVEL:"silent"}));
  const boundary=createTenantBoundary({
    authenticate:async req=>req.get("authorization")==="Synthetic test-only-token"?{actorId:U}:null,
    resolveMembership:async(actor,school)=> {
      if(school===B) return null;
      if(school==="dddddddd-4444-4444-8444-dddddddddddd") throw new Error("synthetic-secret");
      return valid(actor,school);
    }
  });
  app.use(requestContext(logger));
  app.get("/test-only",boundary.middleware,(req,res)=>sendSuccess(res,{schoolId:boundary.requireScope(req).schoolId}));
  app.use(errorHandler(logger));
  await serve(app,async base=>{
    const auth={Authorization:"Synthetic test-only-token"};
    for(const [headers,status,errorCode] of [
      [{"X-School-Id":A},401,"AUTHENTICATION_REQUIRED"],
      [auth,400,"INVALID_TENANT_SELECTOR"],
      [{...auth,"X-School-Id":B},403,"TENANT_ACCESS_DENIED"],
      [{...auth,"X-School-Id":"dddddddd-4444-4444-8444-dddddddddddd"},503,"TENANT_AUTHORITY_UNAVAILABLE"],
    ]){
      const response=await fetch(base+"/test-only",{headers}); assert.equal(response.status,status);
      const json=await response.json(); assert.equal(json.error.code,errorCode);
      assert.equal(json.success,false); assert.ok(!JSON.stringify(json).includes("synthetic-secret"));
      assert.equal(response.headers.get("cache-control"),"no-store");
    }
    const response=await fetch(base+"/test-only",{headers:{...auth,"X-School-Id":A}});
    assert.equal(response.status,200); assert.equal((await response.json()).data.schoolId,A);
  });
});

test("normal School Nest app exposes no synthetic tenant or school routes",async()=>{
  await serve(createApp({config:readConfig({NODE_ENV:"test",API_LOG_LEVEL:"silent"})}),async base=>{
    for(const route of ["/api/v1/schools","/api/v1/tenant-context","/api/v1/tenant-probes"]){
      const r=await fetch(base+route,{headers:{"X-School-Id":A,Authorization:"Synthetic test-only-token"}});
      assert.equal(r.status,404); await r.json();
    }
  });
});

const identity={db:"schoolnest_test",role:"schoolnest_test_app",session_role:"schoolnest_test_app",major:19,
  superuser:false,bypassrls:false,parent_rls:true,child_rls:true,prior_scope:null};
function fakeDb(overrides={},options={}){
  const events=[];
  const db={$transaction:async(work,limits)=>{
    events.push({kind:"begin",limits}); let scope=null, reads=0;
    const tx={
      tenantRlsProbe:{},tenantRlsProbeItem:{},
      $queryRaw:async(strings,...values)=>{
        const sql=strings.join("?"); events.push({kind:"query",sql,values});
        if(sql.includes("current_database")) return [{...identity,...overrides}];
        if(sql.includes("set_config")){scope=values[0];return [{value:options.setMismatch?"invalid":scope}];}
        if(sql.includes("current_school_id()")){reads++;return [{school_id:options.readMismatch===reads?B:scope}];}
        throw new Error("unexpected query");
      }
    };
    try { const result=await work(tx);events.push({kind:"commit"});return result; }
    catch(error){events.push({kind:"rollback"});throw error;}
  }};
  return {db,events};
}

test("unbound request is rejected before transaction acquisition; authorized scope uses bound parameter and local true",async()=>{
  const boundary=createTenantBoundary(authority);const {db,events}=fakeDb();const run=createTenantTransactionRunner(boundary,db);
  await assert.rejects(run(request().req,async()=>{}),code("TENANT_ACCESS_DENIED"));
  assert.equal(events.length,0);
  const {req}=await authorized(boundary);
  assert.equal(await run(req,async(data,scope)=>{
    assert.deepEqual(Object.keys(data),["tenantRlsProbe","tenantRlsProbeItem"]); assert.equal(scope.schoolId,A);
    return 17;
  }),17);
  assert.deepEqual(events[0].limits,{maxWait:2000,timeout:5000});
  const set=events.find(e=>e.sql?.includes("set_config"));
  assert.deepEqual(set.values,[A]); assert.match(set.sql,/set_config\('schoolnest.school_id', \?, true\)/);
  assert.ok(!set.sql.includes(A)); assert.equal(events.at(-1).kind,"commit");
});

test("wrong database, role, server, bypass, inactive RLS or stale context fail before setter and operation",async()=>{
  const boundary=createTenantBoundary(authority);const {req}=await authorized(boundary);
  for(const wrong of [{db:"schoolnest_dev"},{role:"postgres"},{session_role:"postgres"},{major:18},{superuser:true},
    {bypassrls:true},{parent_rls:false},{child_rls:false},{prior_scope:B},{prior_scope:"malformed"}]){
    const {db,events}=fakeDb(wrong);let called=false;
    await assert.rejects(createTenantTransactionRunner(boundary,db)(req,async()=>{called=true;}),code("TENANT_TRANSACTION_REJECTED"));
    assert.equal(called,false);assert.equal(events.filter(e=>e.kind==="query").length,1);assert.equal(events.at(-1).kind,"rollback");
  }
});

test("setter/readback mismatch, changed scope, callback failure and request close roll back",async()=>{
  const boundary=createTenantBoundary(authority);
  for(const options of [{setMismatch:true},{readMismatch:1},{readMismatch:2}]){
    const {req}=await authorized(boundary);const {db,events}=fakeDb({},options);let called=false;
    await assert.rejects(createTenantTransactionRunner(boundary,db)(req,async()=>{called=true;}),code("TENANT_TRANSACTION_REJECTED"));
    assert.equal(called,options.readMismatch===2);assert.equal(events.at(-1).kind,"rollback");
  }
  const {req,res}=await authorized(boundary);const {db,events}=fakeDb();const run=createTenantTransactionRunner(boundary,db);
  const synthetic=new Error("rollback");
  await assert.rejects(run(req,async()=>{throw synthetic;}),e=>e===synthetic);
  assert.equal(events.at(-1).kind,"rollback");
  await assert.rejects(run(req,async()=>{res.emit("close");}),code("TENANT_ACCESS_DENIED"));
  assert.equal(events.at(-1).kind,"rollback");
});

test("nested or simultaneous same-request transaction rejected; independent requests use separate scope values",async()=>{
  const boundary=createTenantBoundary(authority);const {db,events}=fakeDb();const run=createTenantTransactionRunner(boundary,db);
  const [{req:a},{req:b}]=await Promise.all([authorized(boundary,A),authorized(boundary,B)]);
  await Promise.all([
    run(a,async(_data,scope)=>{assert.equal(scope.schoolId,A);await assert.rejects(run(a,async()=>{}),code("TENANT_TRANSACTION_REJECTED"));}),
    run(b,async(_data,scope)=>{assert.equal(scope.schoolId,B);})
  ]);
  assert.deepEqual(events.filter(e=>e.sql?.includes("set_config")).map(e=>e.values[0]).sort(),[A,B]);
  assert.equal(events.filter(e=>e.kind==="begin").length,2);
});
