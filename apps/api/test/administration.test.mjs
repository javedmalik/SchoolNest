import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {parseAdministration,createAdministration} from "../src/modules/administration/administration.ts";
import {createAuthRouter} from "../src/modules/authentication/auth-routes.ts";
import {createApp} from "../src/app.ts";
import {readConfig} from "../src/config/env.ts";
const actor={user:randomUUID(),sid:randomUUID(),school:randomUUID()};
test("administration input uses strict allowlisted actions and rejects spoofed identity and school scope",()=>{
 assert.throws(()=>parseAdministration({action:"platform.list",query:"",status:"",offset:0,actorId:actor.user}));
 assert.throws(()=>parseAdministration({action:"school.details",offset:0,memberOffset:0,schoolId:actor.school}));
 assert.throws(()=>parseAdministration({action:"sql",query:"SELECT 1"}));
 assert.throws(()=>parseAdministration({action:"platform.invite",schoolId:actor.school,email:"real@example.com"}));
 assert.throws(()=>parseAdministration({action:"school.invite",email:"test@example.invalid",role:"SCHOOL_ADMIN"}));
 assert.throws(()=>parseAdministration({action:"platform.price",tier:"BASIC",slab:"S1",monthlyPaise:-1,version:1}));
 assert.equal(parseAdministration({action:"platform.create",code:"test-abc",name:" Demo ",region:"",tier:"BASIC",slab:"S1",cycle:"MONTHLY"}).name,"Demo");
});
test("academic parent type, ISO date, chronology and version contracts",()=>{
 const base={action:"school.item",id:null,version:0,kind:"YEAR",parentId:null,label:"Year",startsOn:"2027-04-01",endsOn:"2028-03-31"};
 assert.equal(parseAdministration(base).kind,"YEAR");
 for(const changes of [{version:1},{startsOn:"2027-02-30"},{endsOn:"2027-01-01"},{kind:"TERM"},{kind:"CLASS"},{parentId:actor.school}])assert.throws(()=>parseAdministration({...base,...changes}));
 assert.equal(parseAdministration({...base,kind:"TERM",parentId:actor.school}).kind,"TERM");
});
test("repository passes only authenticated actor/session/school, uses parameter binding and maps safe errors",async()=>{
 let params;
 const service=createAdministration({$queryRaw:async(_sql,...values)=>{params=values;return [{result:{changed:true}}]}});
 assert.deepEqual(await service(actor,parseAdministration({action:"school.member_status",id:randomUUID(),status:"SUSPENDED",version:1})),{changed:true});
 assert.deepEqual(params.slice(0,4),[actor.user,actor.sid,actor.school,"school.member_status"]);
 await assert.rejects(()=>service({...actor,school:null},parseAdministration({action:"school.details",offset:0,memberOffset:0})),e=>e.code==="TENANT_ACCESS_DENIED");
 for(const [error,code] of [["DENIED","TENANT_ACCESS_DENIED"],["CONFLICT","CONFLICT"],["NOT_FOUND","NOT_FOUND"],["INVALID","VALIDATION_ERROR"],["arbitrary","SERVICE_UNAVAILABLE"]]){
  const s=createAdministration({$queryRaw:async()=>[{result:{error}}]});
  await assert.rejects(()=>s(actor,parseAdministration({action:"access"})),e=>e.code===code);
 }
});
test("admin route denies anonymous, rejects invalid request before repository, and preserves authenticated scope",async()=>{
 let calls=0;
 const auth={authenticate:async()=>actor};
 const router=createAuthRouter(auth,async()=>{},undefined,async(a,input)=>{calls++;assert.deepEqual(a,actor);assert.deepEqual(input,{action:"access"});return {platform:[]};});
 const app=createApp({config:readConfig({NODE_ENV:"test",API_LOG_LEVEL:"silent"}),testAuthRouter:router});
 const server=app.listen(0,"127.0.0.1");await new Promise(r=>server.once("listening",r));
 try{
  const url="http://127.0.0.1:"+server.address().port+"/api/v1/auth/administration";
  const post=(body,token=false)=>fetch(url,{method:"POST",headers:{"content-type":"application/json",...(token?{Authorization:"Bearer abc.def.ghi"}:{})},body:JSON.stringify(body)});
  assert.equal((await post({action:"access"})).status,401);
  assert.equal((await post({action:"access",schoolId:actor.school},true)).status,400);
  const ok=await post({action:"access"},true);assert.equal(ok.status,200);assert.equal(ok.headers.get("cache-control"),"no-store");assert.equal(calls,1);
 }finally{await new Promise(r=>server.close(r));}
});
