// Interactive synthetic identities only: never run this against real data.
import pg from "pg";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";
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
const pass=randomBytes(32).toString("base64url")+"!A";
let stage="configuration";
try{
  if(!process.stdout.isTTY || !process.stdin.isTTY) throw new Error("Interactive terminal required.");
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
    for(const [s,u,role] of [[school,user,"TEACHER"],[foreign,other,"TEACHER"],[foreign,user,"TEACHER"],[school,priv,"SCHOOL_ADMIN"]]){
      await owner.query("INSERT INTO schoolnest.school_memberships(school_id,user_id,status) VALUES($1,$2,'ACTIVE')",[s,u]);
      await owner.query("INSERT INTO schoolnest.auth_school_roles VALUES($1,$2,$3)",[s,u,role]);
    }
    await owner.query("INSERT INTO schoolnest.auth_platform_admins(user_id) VALUES($1)",[priv]);
    await owner.query("INSERT INTO schoolnest.auth_mfa(user_id,encrypted_secret) VALUES($1,$2)",[priv,seal(keys.mfa,priv,f.secret)]);
    await owner.query("COMMIT");seeded=true;
  }catch(e){await owner.query("ROLLBACK");throw e;}

  stage="test runtime";
  runtime=await createTestAuthRuntime(process.env,async msg=>{
    if (![email,adminEmail,phone].includes(msg.destination)) return;
    console.log("ONE-TIME SYNTHETIC CODE (private terminal only):",msg.code,"Purpose:",msg.purpose);
  });
  for(let i=0;i<50 && runtime.redis.status!=="ready";i++) await new Promise(r=>setTimeout(r,100));
  assert.equal(runtime.redis.status,"ready");
  const app=createApp({config:readConfig({NODE_ENV:"test",API_LOG_LEVEL:"silent",HOST:"127.0.0.1",PORT:"4100"}),testAuthRouter:runtime.router});
  server=app.listen(4100,"127.0.0.1");
  await new Promise((resolve,reject)=>{server.once("listening",resolve);server.once("error",reject);});
  console.log("School Nest isolated browser TEST API ready at 127.0.0.1:4100.");
  console.log("Synthetic teacher email:",email);
  console.log("Synthetic phone:",phone);
  console.log("Synthetic admin email:",adminEmail);
  console.log("Synthetic password (both accounts):",pass);
  console.log("Synthetic admin TOTP secret for authenticator:",f.secret);
  console.log("School IDs:",school,foreign);
  console.log("Press Ctrl+C to stop and delete only this run's synthetic records.");
  await new Promise(resolve=>{process.once("SIGINT",resolve);process.once("SIGTERM",resolve);});
}catch{console.error("FAIL: interactive browser test setup at "+stage+"; no secret details logged.");process.exitCode=1;}
finally{
  if(server?.listening) await new Promise(resolve=>server.close(resolve));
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
