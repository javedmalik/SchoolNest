// Persistent SYNTHETIC accounts in schoolnest_test only. No real account or provider.
import pg from "pg";
import process from "node:process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { readConfig as readInfra } from "../../../scripts/verify-infra.mjs";
import { selectTarget } from "./db-local.mjs";
import { hashPassword } from "../src/modules/authentication/password-hashing.ts";
import { readAuthKeys,newFactor,seal,totpStep,randomToken } from "../src/modules/authentication/auth-crypto.ts";
import { createTestAuthRuntime } from "../src/modules/authentication/auth-runtime.ts";
import { createApp } from "../src/app.ts";
import { readConfig } from "../src/config/env.ts";

const permissions=["directory.read","directory.write","plans.write","invitations.write","audit.read","administrators.manage"];
const [command,extra]=process.argv.slice(2);
let client,runtime,server,rl;
try {
 if(extra||!["platform","member","serve"].includes(command)||!process.stdin.isTTY||!process.stdout.isTTY||process.env.NODE_ENV!=="test"||process.env.SCHOOLNEST_AUTH_TEST_ACK!=="YES") throw new Error("guard");
 const keys=readAuthKeys(process.env);
 if(command==="serve"){
  runtime=await createTestAuthRuntime(process.env,async message=>{
   if(message.kind==="EMAIL"&&message.destination.endsWith("@example.invalid")) console.log("SYNTHETIC code for",message.destination,message.purpose,message.code);
  },true);
  for(let i=0;i<50&&runtime.redis.status!=="ready";i++) await new Promise(r=>setTimeout(r,100));
  if(runtime.redis.status!=="ready") throw new Error("redis");
  const app=createApp({config:readConfig({NODE_ENV:"test",HOST:"127.0.0.1",PORT:"4100",API_LOG_LEVEL:"silent"}),testAuthRouter:runtime.router});
  server=app.listen(4100,"127.0.0.1");
  await new Promise((resolve,reject)=>{server.once("listening",resolve);server.once("error",reject);});
  console.log("School Nest Phase 02 TEST API ready at 127.0.0.1:4100. Persistent synthetic test records only.");
  await new Promise(resolve=>{process.once("SIGINT",resolve);process.once("SIGTERM",resolve);});
 } else {
  client=new pg.Client(selectTarget("test","migrator",readInfra(process.env)));
  await client.connect();
  const {rows:[identity]}=await client.query("SELECT current_database()='schoolnest_test' AND current_user='schoolnest_test_migrator' AND session_user=current_user AND current_setting('server_version_num')::int/10000=19 AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication) AS ok FROM pg_roles WHERE rolname=current_user");
  if(!identity?.ok) throw new Error("identity");
  const {rows:[migration]}=await client.query("SELECT to_regprocedure('schoolnest.administration_call(uuid,uuid,uuid,text,jsonb)') IS NOT NULL AS ok");
  if(!migration?.ok) throw new Error("migration");
  rl=createInterface({input:process.stdin,output:process.stdout});
  if(await rl.question("Create a persistent SYNTHETIC "+command+" test identity? Type CREATE: ")!=="CREATE") throw new Error("cancel");
  const user=randomUUID(),email=command+"-"+user.slice(0,12)+"@example.invalid",password=randomToken()+"!A",factor=newFactor(user);
  const phc=await hashPassword(password);
  console.log("Synthetic email:",email);
  console.log("Synthetic password (private terminal):",password);
  console.log("TOTP setup secret (private terminal):",factor.secret);
  const code=await rl.question("Add secret to local authenticator, enter current six-digit code: ");
  const step=totpStep(factor.secret,code.trim());
  if(step===null)throw new Error("factor");
  await client.query("BEGIN");
  try {
   await client.query("INSERT INTO schoolnest.users(user_id,display_name,status) VALUES($1,$2,'ACTIVE')",[user,"Synthetic "+command+" "+user.slice(0,8)]);
   await client.query("INSERT INTO schoolnest.login_identities(user_id,kind,normalized_value,verified_at) VALUES($1,'EMAIL',$2,CURRENT_TIMESTAMP)",[user,email]);
   await client.query("INSERT INTO schoolnest.password_credentials(user_id,password_hash,must_change_password) VALUES($1,$2,false)",[user,phc]);
   await client.query("INSERT INTO schoolnest.auth_mfa(user_id,encrypted_secret,confirmed_at,last_step) VALUES($1,$2,CURRENT_TIMESTAMP,$3)",[user,seal(keys.mfa,user,factor.secret),step]);
   if(command==="platform"){
    await client.query("INSERT INTO schoolnest.auth_platform_admins(user_id) VALUES($1)",[user]);
    await client.query("INSERT INTO schoolnest.platform_grants SELECT $1,unnest($2::text[])",[user,permissions]);
   }
   await client.query("INSERT INTO schoolnest.administration_events(actor_id,action,target_id) VALUES($1,$2,$1)",[user,"bootstrap."+command]);
   await client.query("COMMIT");
  } catch(e){await client.query("ROLLBACK");throw e;}
  console.log("PASS: persistent synthetic identity created. Wait for next authenticator code before login.");
  console.log("Member accounts have no school until accepting an invitation addressed to their verified synthetic email.");
 }
}catch{console.error("FAIL: Phase 02 local administration. Check test configuration, migration, acknowledgement or authenticator code. No secrets in diagnostic.");process.exitCode=1;}
finally{rl?.close();if(server?.listening)await new Promise(resolve=>server.close(resolve));if(runtime)await runtime.close();if(client)await client.end();}
