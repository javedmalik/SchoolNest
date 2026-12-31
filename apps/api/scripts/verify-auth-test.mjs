// Explicit test-only synthetic fixtures; no external delivery or real identities.
import pg from "pg";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";
import {generateSync} from "otplib";
import {readConfig as readInfra} from "../../../scripts/verify-infra.mjs";
import {selectTarget} from "./db-local.mjs";
import {hashPassword} from "../src/modules/authentication/password-hashing.ts";
import {createTestAuthRuntime} from "../src/modules/authentication/auth-runtime.ts";
import {createApp} from "../src/app.ts";
import {readConfig} from "../src/config/env.ts";
import {readAuthKeys,newFactor,seal} from "../src/modules/authentication/auth-crypto.ts";

let owner,runtime,server,seeded=false;
const user=randomUUID(),other=randomUUID(),school=randomUUID(),foreign=randomUUID(),priv=randomUUID(),tag=randomBytes(8).toString("hex");
const email="auth-"+tag+"@example.invalid", adminEmail="admin-"+tag+"@example.invalid";
const phone="+999"+String(BigInt("0x"+tag)%1000000000000n).padStart(12,"0");
const pass=randomBytes(32).toString("base64url")+"!A", nextPass=randomBytes(32).toString("base64url")+"!B";
let stage="configuration";
try{
  if(process.env.NODE_ENV!=="test" || process.env.SCHOOLNEST_AUTH_TEST_ACK!=="YES") throw new Error("Test acknowledgement missing.");
  const keys=readAuthKeys(process.env);
  owner=new pg.Client(selectTarget("test","migrator",readInfra(process.env)));
  await owner.connect();
  const {rows:[id]}=await owner.query("SELECT current_database() AS db,current_user AS role,session_user AS session_role,current_setting('server_version_num')::int/10000 AS major,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user");
  assert.deepEqual(id,{db:"schoolnest_test",role:"schoolnest_test_migrator",session_role:"schoolnest_test_migrator",major:19,rolsuper:false,rolbypassrls:false});
  stage="synthetic setup";
  const phc=await hashPassword(pass), f=newFactor(priv);
  await owner.query("BEGIN");
  try{
    for(const u of [user,other,priv]) await owner.query("INSERT INTO schoolnest.users(user_id,display_name,status) VALUES($1,'Synthetic auth verification','ACTIVE')",[u]);
    for(const [u,e] of [[user,email],[priv,adminEmail]]) {
      await owner.query("INSERT INTO schoolnest.login_identities(user_id,kind,normalized_value,verified_at) VALUES($1,'EMAIL',$2,CURRENT_TIMESTAMP)",[u,e]);
      await owner.query("INSERT INTO schoolnest.password_credentials(user_id,password_hash,must_change_password) VALUES($1,$2,false)",[u,phc]);
    }
    await owner.query("INSERT INTO schoolnest.login_identities(user_id,kind,normalized_value,verified_at) VALUES($1,'PHONE',$2,CURRENT_TIMESTAMP)",[user,phone]);
    for(const [s,suffix] of [[school,"a"],[foreign,"b"]]) await owner.query("INSERT INTO schoolnest.schools(school_id,school_code,name,status) VALUES($1,$2,'Synthetic auth school','ACTIVE')",[s,"auth-"+tag+"-"+suffix]);
    for(const [s,u,role] of [[school,user,"TEACHER"],[foreign,other,"TEACHER"],[school,priv,"SCHOOL_ADMIN"]]){
      await owner.query("INSERT INTO schoolnest.school_memberships(school_id,user_id,status) VALUES($1,$2,'ACTIVE')",[s,u]);
      await owner.query("INSERT INTO schoolnest.auth_school_roles VALUES($1,$2,$3)",[s,u,role]);
    }
    await owner.query("INSERT INTO schoolnest.auth_platform_admins(user_id) VALUES($1)",[priv]);
    await owner.query("INSERT INTO schoolnest.auth_mfa(user_id,encrypted_secret) VALUES($1,$2)",[priv,seal(keys.mfa,priv,f.secret)]);
    await owner.query("COMMIT");seeded=true;
  }catch(e){await owner.query("ROLLBACK");throw e;}
  const messages=[];
  stage="test runtime";
  runtime=await createTestAuthRuntime(process.env,async msg=>{messages.push(msg);});
  for(let i=0;i<50 && runtime.redis.status!=="ready";i++) await new Promise(r=>setTimeout(r,100));
  assert.equal(runtime.redis.status,"ready");
  const app=createApp({config:readConfig({NODE_ENV:"test",API_LOG_LEVEL:"silent"}),testAuthRouter:runtime.router});
  server=app.listen(0,"127.0.0.1");
  await new Promise(resolve=>server.once("listening",resolve));
  const base="http://127.0.0.1:"+server.address().port+"/api/v1/auth";
  async function request(path,body,status,access,schoolId){
    const headers={...(body!==undefined?{"content-type":"application/json"}:{}),...(access?{authorization:"Bearer "+access}:{}),...(schoolId?{"x-school-id":schoolId}:{})};
    const r=await fetch(base+path,{method:body===undefined?"GET":"POST",headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
    assert.equal(r.status,status);assert.equal(r.headers.get("cache-control"),"no-store");
    return (await r.json()).data;
  }
  stage="password login and school scope";
  await request("/login",{kind:"EMAIL",value:email,password:"wrong"},401);
  const logged=await request("/login",{kind:"EMAIL",value:email,password:pass},200);
  assert(logged.accessToken);assert(logged.refreshToken);
  const list=await request("/schools",undefined,200,logged.accessToken);assert.deepEqual(list,[{school_id:school}]);
  await request("/schools/select",{schoolId:foreign},403,logged.accessToken);
  const scoped=await request("/schools/select",{schoolId:school},200,logged.accessToken);
  await request("/tenant",undefined,200,scoped.accessToken,school);
  await request("/tenant/manage-check",undefined,403,scoped.accessToken,school);
  await request("/platform/check",undefined,403,logged.accessToken);
  await request("/tenant",undefined,401,scoped.accessToken,foreign);
  console.log("PASS: password login, live membership, foreign-school rejection");
  stage="refresh rotation/reuse";
  const rotated=await request("/refresh",{refreshToken:logged.refreshToken},200);
  await request("/refresh",{refreshToken:logged.refreshToken},401);
  await request("/schools",undefined,401,rotated.accessToken);
  console.log("PASS: refresh rotation and session family revocation on reuse");
  stage="phone OTP";
  const otp=await request("/otp/request",{phone},202);
  const otpLogin=await request("/otp/verify",{challengeId:otp.challengeId,code:messages.pop().code},200);
  await request("/logout",{},200,otpLogin.accessToken);
  await request("/schools",undefined,401,otpLogin.accessToken);
  console.log("PASS: synthetic phone OTP, logout and revocation");
  stage="reset and privilege MFA";
  const reset=await request("/password/reset/request",{kind:"EMAIL",value:email},202);
  const resetCode=messages.pop().code;
  await request("/password/reset/confirm",{challengeId:reset.challengeId,code:resetCode,password:nextPass},200);
  await request("/password/reset/confirm",{challengeId:reset.challengeId,code:resetCode,password:nextPass},401);
  await request("/login",{kind:"EMAIL",value:email,password:pass},401);
  const newLogin=await request("/login",{kind:"EMAIL",value:email,password:nextPass},200);
  const start=await request("/login",{kind:"EMAIL",value:adminEmail,password:pass},200);
  assert.equal(start.mfaRequired,true);assert(!start.accessToken);
  const mfa=await request("/mfa/login",{challengeId:start.challengeId,proof:start.proof,code:generateSync({secret:f.secret})},200);
  assert(mfa.accessToken);
  await request("/platform/check",undefined,200,mfa.accessToken);
  const adminScope=await request("/schools/select",{schoolId:school},200,mfa.accessToken);
  await request("/tenant/manage-check",undefined,200,adminScope.accessToken,school);
  console.log("PASS: reset single use, old password rejected, privileged MFA challenge");
  stage="MFA enrollment and recovery";
  const setup=await request("/mfa/enroll",{password:nextPass},200,newLogin.accessToken);
  const secret=new URL(setup.uri).searchParams.get("secret");
  const recovery=await request("/mfa/confirm",{code:generateSync({secret})},200,newLogin.accessToken);
  assert.equal(recovery.recoveryCodes.length,8);
  await request("/schools",undefined,401,newLogin.accessToken);
  // Rate limits deliberately constrain repeated attempts; the service is tested directly here.
  const p=await runtime.service.login("EMAIL",email,nextPass);
  const recovered=await runtime.service.mfaLogin(p.challengeId,p.proof,recovery.recoveryCodes[0]);
  assert(recovered.accessToken);
  await runtime.service.logout(await runtime.service.authenticate(recovered.accessToken));
  const p2=await runtime.service.login("EMAIL",email,nextPass);
  await assert.rejects(runtime.service.mfaLogin(p2.challengeId,p2.proof,recovery.recoveryCodes[0]));
  console.log("PASS: MFA enrollment, session revocation, one-time recovery");
  stage="complete";console.log("PASS: Phase 01F isolated synthetic auth integration");
}catch{console.error("FAIL: Phase 01F test acceptance at "+stage+"; no secret details logged.");process.exitCode=1;}
finally{
  if(server) await new Promise(resolve=>server.close(resolve));
  if(runtime) await runtime.close();
  if(owner){
    if(seeded){
      try{
        await owner.query("BEGIN");
        const users=[user,other,priv];
        // Fixed table names; all predicates use generated synthetic IDs.
        await owner.query("DELETE FROM schoolnest.auth_refresh_tokens WHERE session_id IN (SELECT session_id FROM schoolnest.auth_sessions WHERE user_id=ANY($1::uuid[]))",[users]);
        for(const table of ["auth_events","auth_challenges","auth_recovery_codes","auth_mfa","auth_sessions","auth_platform_admins","auth_school_roles","password_credentials","login_identities","school_memberships","users"])
          await owner.query("DELETE FROM schoolnest."+table+" WHERE user_id=ANY($1::uuid[])",[users]);
        await owner.query("DELETE FROM schoolnest.schools WHERE school_id=ANY($1::uuid[])",[[school,foreign]]);
        await owner.query("COMMIT");console.log("PASS: synthetic fixture cleanup");
      }catch{await owner.query("ROLLBACK");console.error("FAIL: synthetic fixture cleanup; inspect test-only identities tagged "+tag);process.exitCode=1;}
    }
    await owner.end();
  }
}
