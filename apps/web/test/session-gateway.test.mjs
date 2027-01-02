import { test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server.js";
import { POST } from "../src/app/api/session/route.ts";
const school="a0000000-0000-4000-8000-000000000001", foreign="a0000000-0000-4000-8000-000000000002";
const jwt="synthetic.header.signature", refresh="x".repeat(43);
function request(body,cookie="",origin="http://127.0.0.1:3000"){
 return new NextRequest("http://127.0.0.1:3000/api/session",{method:"POST",headers:{host:"127.0.0.1:3000",origin,"content-type":"application/json",...(cookie?{cookie}:{})},body:JSON.stringify(body)});
}
test("gateway blocks production, cross-origin and unrecognized action; opaque cookie and live tenant enforcement",async t=>{
 const original=globalThis.process.env.NODE_ENV;
 t.after(()=>{if(original===undefined)delete globalThis.process.env.NODE_ENV;else globalThis.process.env.NODE_ENV=original;});
 globalThis.process.env.NODE_ENV="production";
 assert.equal((await POST(request({action:"context"}))).status,404);
 globalThis.process.env.NODE_ENV="development";
 assert.equal((await POST(request({action:"login"},"","https://untrusted.example"))).status,403);
 assert.equal((await POST(request({action:"context"}))).status,401);
 let scoped=false,revoked=false,refreshCount=0;
 t.mock.method(globalThis,"fetch",async(url,opts)=>{
   const route=new globalThis.URL(url).pathname;const body=opts.body?JSON.parse(opts.body):{};
   assert.equal(new globalThis.URL(url).origin,"http://127.0.0.1:4100");
   if(route.endsWith("/login"))return globalThis.Response.json({success:true,data:{accessToken:jwt,refreshToken:refresh,expiresIn:300}});
   if(route.endsWith("/refresh")){refreshCount++;assert.equal(body.refreshToken,refresh);scoped=false;return globalThis.Response.json({success:true,data:{accessToken:jwt,refreshToken:refresh,expiresIn:300}});}
   assert.equal(opts.headers.Authorization,"Bearer "+jwt);
   if(route.endsWith("/schools/select")){if(body.schoolId!==school)return globalThis.Response.json({}, {status:403});scoped=true;return globalThis.Response.json({success:true,data:{accessToken:jwt,permissions:["school.read"],expiresIn:300}});}
   if(route.endsWith("/schools"))return globalThis.Response.json({success:true,data:[{school_id:school}]});
   if(route.endsWith("/tenant")){assert.equal(opts.headers["X-School-Id"],school);assert.equal(scoped,true);return globalThis.Response.json({success:true,data:{schoolId:school,permissions:["school.read","unapproved.permission"]}});}
   if(route.endsWith("/administration")){assert.equal(body.action,"school.details");assert.equal(scoped,true);return globalThis.Response.json({success:true,data:{manage:false,items:[]}});}
   if(route.endsWith("/logout")){revoked=true;return globalThis.Response.json({success:true,data:{revoked:true}});}
   throw new Error("Unexpected URL.");
 });
 const login=await POST(request({action:"login",kind:"EMAIL",value:"sample@example.invalid",password:"synthetic-password"}));
 assert.equal(login.status,200);assert.deepEqual(await login.json(),{signedIn:true});
 const set=login.headers.get("set-cookie");assert.match(set,/HttpOnly/i);assert.match(set,/SameSite=strict/i);assert.ok(!set.includes(refresh));assert.ok(!set.includes(jwt));
 const cookie=set.split(";")[0];
 assert.equal((await POST(request({action:"select",schoolId:foreign},cookie))).status,403);
 assert.equal((await POST(request({action:"administration",schoolId:school,request:{action:"school.details",offset:0,memberOffset:0}},cookie))).status,403);
 const choice=await POST(request({action:"select",schoolId:school},cookie));
 assert.deepEqual(await choice.json(),{signedIn:true,schools:[{schoolId:school}],schoolId:school,permissions:["school.read"]});
 assert.equal((await POST(request({action:"administration",schoolId:foreign,request:{action:"school.details",offset:0,memberOffset:0}},cookie))).status,403);
 assert.equal((await POST(request({action:"administration",schoolId:foreign,request:{action:"school.item",kind:"BRANCH",label:"Stale tab"}},cookie))).status,403);
 assert.equal((await POST(request({action:"administration",request:{action:"school.details",offset:0,memberOffset:0}},cookie))).status,400);
 const admin=await POST(request({action:"administration",schoolId:school,request:{action:"school.details",offset:0,memberOffset:0}},cookie));
 assert.equal(admin.status,200);assert.deepEqual(await admin.json(),{manage:false,items:[]});
 const now=Date.now();t.mock.method(Date,"now",()=>now+285_000);
 const status=await POST(request({action:"context"},cookie));assert.equal(status.status,200);assert.equal(refreshCount,1);
 assert.equal((await POST(request({action:"clearSchool"},cookie))).status,200);
 assert.equal((await POST(request({action:"administration",schoolId:school,request:{action:"school.details",offset:0,memberOffset:0}},cookie))).status,403);
 assert.equal((await POST(request({action:"logout"},cookie))).status,200);assert.equal(revoked,true);
 assert.equal((await POST(request({action:"context"},cookie))).status,401);
});
