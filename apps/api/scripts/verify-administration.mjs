import pg from "pg";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {readConfig} from "../../../scripts/verify-infra.mjs";
import {selectTarget} from "./db-local.mjs";
import {verifyAdministrationCatalog} from "./verify-administration-catalog.mjs";
async function main(){
 assert.equal(process.env.NODE_ENV,"test");assert.equal(process.env.SCHOOLNEST_AUTH_TEST_ACK,"YES");
 const owner=new pg.Client(selectTarget("test","migrator",readConfig(process.env)));
 const config=selectTarget("test","app",readConfig(process.env));
 const auth=new pg.Client({...config,user:"schoolnest_test_auth",password:process.env.SCHOOLNEST_AUTH_TEST_DB_PASSWORD});
 const root=randomUUID(),member=randomUUID(),other=randomUUID(),nomfa=randomUUID(),users=[root,member,other,nomfa],sessions=users.map(()=>randomUUID());
 const tag=randomUUID().slice(0,12),emails=users.map((_,i)=>"verify-"+tag+"-"+i+"@example.invalid");
 let seeded=false;
 try{
  await owner.connect();
  const {rows:[identity]}=await owner.query("SELECT current_database()='schoolnest_test' AND current_user='schoolnest_test_migrator' AND session_user=current_user AND current_setting('server_version_num')::int/10000=19 AND NOT(rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication) AS ok FROM pg_roles WHERE rolname=current_user");
  assert.ok(identity?.ok);await verifyAdministrationCatalog(owner,"schoolnest_test_app",true);
  await owner.query("BEGIN");
  try{
   for(let i=0;i<users.length;i++){
    await owner.query("INSERT INTO schoolnest.users(user_id,display_name,status) VALUES($1,'Synthetic phase 02 verification','ACTIVE')",[users[i]]);
    await owner.query("INSERT INTO schoolnest.login_identities(user_id,kind,normalized_value,verified_at) VALUES($1,'EMAIL',$2,CURRENT_TIMESTAMP)",[users[i],emails[i]]);
    // Synthetic SQL session fixtures only; real auth HTTP verified separately.
    await owner.query("INSERT INTO schoolnest.auth_sessions(session_id,user_id,credential_version,auth_method,mfa_at,expires_at) VALUES($1,$2,0,'PASSWORD',CASE WHEN $3::boolean THEN CURRENT_TIMESTAMP ELSE NULL END,CURRENT_TIMESTAMP+interval '1 hour')",[sessions[i],users[i],i!==3]);
    if(i!==3)await owner.query("INSERT INTO schoolnest.auth_mfa(user_id,encrypted_secret,confirmed_at) VALUES($1,repeat('x',40),CURRENT_TIMESTAMP)",[users[i]]);
   }
   await owner.query("INSERT INTO schoolnest.auth_platform_admins(user_id) VALUES($1),($2)",[root,nomfa]);
   await owner.query("INSERT INTO schoolnest.platform_grants SELECT u,p FROM unnest($1::uuid[]) u CROSS JOIN unnest($2::text[]) p",[[root,nomfa],["directory.read","directory.write","plans.write","invitations.write","audit.read","administrators.manage"]]);
   await owner.query("COMMIT");seeded=true;
  }catch(e){await owner.query("ROLLBACK");throw e;}
  await auth.connect();
  assert.equal((await auth.query("SELECT current_database()='schoolnest_test' AND current_user='schoolnest_test_auth' AND session_user=current_user AND current_setting('server_version_num')::int/10000=19 AND NOT(rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication) AS ok FROM pg_roles WHERE rolname=current_user")).rows[0].ok,true);
  await auth.query("BEGIN");
  const call=async(i,school,action,data={})=>(await auth.query("SELECT schoolnest.administration_call($1,$2,$3,$4,$5) AS r",[users[i],sessions[i],school,action,JSON.stringify(data)])).rows[0].r;
  const denied=async(...args)=>assert.equal((await call(...args)).error,"DENIED");
  assert.ok((await call(0,null,"access")).platform.includes("administrators.manage"));
  await denied(1,null,"platform.list",{query:"",offset:0,status:""});
  await denied(3,null,"platform.list",{query:"",offset:0,status:""});
  const make=async suffix=>{const result=await call(0,null,"platform.create",{code:"phase02-"+tag+"-"+suffix,name:"Synthetic school "+suffix,region:"",tier:"BASIC",slab:"S1",cycle:"MONTHLY"});assert.equal(result.changed,true);return result.schoolId;};
  const a=await make("a"),b=await make("b");
  assert.equal((await call(0,null,"platform.create",{code:"phase02-"+tag+"-a",name:"duplicate",region:"",tier:"BASIC",slab:"S1",cycle:"MONTHLY"})).error,"CONFLICT");
  for(const s of [a,b]) assert.equal((await call(0,null,"platform.status",{schoolId:s,status:"ACTIVE",version:1})).changed,true);
  assert.equal((await call(0,null,"platform.status",{schoolId:a,status:"SUSPENDED",version:1})).error,"CONFLICT");
  assert.equal((await call(0,null,"platform.edit",{schoolId:a,name:"Updated synthetic school",region:"Test",version:2})).changed,true);
  console.log("PASS: platform grants / MFA, duplicate school, trial creation, lifecycle and optimistic concurrency");
  const inv=await call(0,null,"platform.invite",{schoolId:a,email:emails[1]});assert.equal(inv.changed,true);
  await denied(2,null,"invitations.accept",{id:inv.id});
  assert.equal((await call(1,null,"invitations.accept",{id:inv.id})).changed,true);
  assert.ok((await call(1,null,"access")).schools.some(s=>s.school_id===a));
  await denied(1,null,"invitations.accept",{id:inv.id});
  const am=(await call(0,null,"platform.details",{schoolId:a})).administrators.find(x=>x.user_id===member);
  assert.equal((await call(0,null,"platform.admin_member_status",{schoolId:a,id:member,status:"SUSPENDED",version:am.version})).error,"CONFLICT");
  await denied(0,a,"school.details",{offset:0,memberOffset:0});
  await denied(1,b,"school.details",{offset:0,memberOffset:0});
  console.log("PASS: invitation identity binding, single use, platform is not tenant admin, foreign school denied");
  assert.equal((await call(1,a,"school.profile",{board:"CBSE",udise:"",address:"Synthetic",color:"#3D5EE1",version:0})).changed,true);
  const branch=await call(1,a,"school.item",{id:null,version:0,kind:"BRANCH",parentId:null,label:"Branch One",address:"Synthetic address",startsOn:null,endsOn:null});assert.equal(branch.changed,true);
  const item=await call(1,a,"school.item",{id:null,version:0,kind:"YEAR",parentId:null,label:"2027–28",startsOn:"2027-04-01",endsOn:"2028-03-31"});assert.equal(item.changed,true);
  assert.equal((await call(1,a,"school.item",{id:null,version:0,kind:"TERM",parentId:item.id,label:"Term 1",startsOn:"2027-03-01",endsOn:"2027-09-30"})).error,"INVALID");
  assert.equal((await call(1,a,"school.item",{id:null,version:0,kind:"TERM",parentId:item.id,label:"Term 1",startsOn:"2027-04-01",endsOn:"2027-09-30"})).changed,true);
  assert.equal((await call(1,a,"school.archive_item",{id:item.id,version:1})).error,"CONFLICT");
  const invite2=await call(0,null,"platform.invite",{schoolId:b,email:emails[2]});assert.equal((await call(2,null,"invitations.accept",{id:invite2.id})).changed,true);
  assert.equal((await call(2,b,"school.item",{id:null,version:0,kind:"TERM",parentId:item.id,label:"Foreign term",startsOn:"2027-04-01",endsOn:"2027-09-30"})).error,"INVALID");
  await denied(1,b,"school.profile",{board:"X",udise:"",address:"",color:"#000000",version:0});
  const r=await call(1,a,"school.details",{offset:0,memberOffset:0});assert.equal(r.totalItems,3);assert.ok(r.manage);
  const sub=(await call(0,null,"platform.details",{schoolId:a})).subscription;
  assert.equal(sub.status,"TRIAL");assert.equal(sub.tier,"BASIC");assert.equal(r.entitlements.ai,true);assert.equal(r.entitlements.hostel,false);
  assert.equal((await call(0,null,"platform.feature",{schoolId:a,feature:"ai",enabled:false})).changed,true);
  assert.equal((await call(1,a,"school.details",{offset:0,memberOffset:0})).entitlements.ai,false);
  assert.equal((await call(0,null,"platform.subscription",{schoolId:a,tier:"PREMIUM",slab:"S2",cycle:"ANNUAL",status:"ACTIVE",version:sub.version})).changed,true);
  assert.equal((await call(1,a,"school.details",{offset:0,memberOffset:0})).entitlements.hostel,true);
  const price=(await call(0,null,"platform.list",{query:"",status:"",offset:0})).prices.find(p=>p.tier==="BASIC"&&p.slab==="S1");
  assert.equal((await call(0,null,"platform.price",{tier:"BASIC",slab:"S1",monthlyPaise:12345,version:price.version})).changed,true);
  assert.equal((await call(0,null,"platform.price",{tier:"BASIC",slab:"S1",monthlyPaise:12345,version:price.version})).error,"CONFLICT");
  console.log("PASS: subscription trial entitlements, overrides, pricing and stale version protection");
  const inv3=await call(1,a,"school.invite",{email:emails[2],role:"TEACHER"});assert.equal(inv3.changed,true);
  assert.equal((await call(2,null,"invitations.accept",{id:inv3.id})).changed,true);
  await denied(2,a,"school.details",{offset:0,memberOffset:0});
  const custom=await call(1,a,"school.custom_role",{label:"Setup viewer"});assert.equal(custom.changed,true);
  assert.equal((await call(1,a,"school.assign_role",{id:other,roleId:custom.id,enabled:true})).changed,true);
  const readOnly=await call(2,a,"school.details",{offset:0,memberOffset:0});assert.equal(readOnly.manage,false);assert.equal(readOnly.members,undefined);
  await denied(2,a,"school.profile",{board:"X",udise:"",address:"",color:"#000000",version:1});
  const m=(await call(1,a,"school.details",{offset:0,memberOffset:0})).members.find(x=>x.user_id===other);
  assert.equal((await call(1,a,"school.member_status",{id:other,status:"SUSPENDED",version:m.version})).changed,true);
  await denied(2,a,"school.details",{offset:0,memberOffset:0});
  console.log("PASS: staff invitations, custom least-privilege role and school membership lifecycle");
  assert.equal((await call(0,null,"platform.grant",{id:nomfa,permission:"directory.read",enabled:false})).changed,true);
  await denied(0,null,"platform.grant",{id:root,permission:"administrators.manage",enabled:false});
  console.log("PASS: platform grant revocation and self-target denial");
  console.log("PASS: profile, academic hierarchy, date constraint, parent archive, cross-tenant parent and scope");
  assert.ok((await call(0,null,"platform.audit",{offset:0})).events.some(x=>x.school_id===a));
  assert.equal((await call(0,null,"platform.status",{schoolId:a,status:"SUSPENDED",version:3})).changed,true);
  await denied(1,a,"school.details",{offset:0,memberOffset:0});
  console.log("PASS: audit records exist and suspension immediately denies tenant access");
  await auth.query("ROLLBACK");
  const {rows:[reset]}=await auth.query("SELECT coalesce(current_setting('schoolnest.school_id',true),'')='' AS ok");assert.ok(reset.ok);
  await owner.query("BEGIN");
  try{
   assert.equal((await owner.query("SELECT count(*)::int AS n FROM schoolnest.school_setup_items")).rows[0].n,0);
   assert.equal((await owner.query("SELECT count(*)::int AS n FROM schoolnest.schools WHERE school_id=ANY($1::uuid[])",[[a,b]])).rows[0].n,0);
   await owner.query("ROLLBACK");
  }catch(e){await owner.query("ROLLBACK");throw e;}
  console.log("PASS: transaction rolled back, scope reset, FORCE owner default denial");
 }finally{
  await auth.end().catch(()=>{});
  if(seeded){
   await owner.query("BEGIN");
   try{
    for(const t of ["platform_grants","auth_platform_admins","auth_sessions","auth_mfa","login_identities","users"])await owner.query("DELETE FROM schoolnest."+t+" WHERE user_id=ANY($1::uuid[])",[users]);
    await owner.query("COMMIT");console.log("PASS: Phase 02 synthetic identity cleanup");
   }catch(e){await owner.query("ROLLBACK");throw e;}
  }
  await owner.end();
 }
}
if(import.meta.main){try{await main();console.log("PASS: Phase 02 test database administration verification");}catch(e){console.error("FAIL: Phase 02 administration test. Check migration/identity/ACLs. Safe type:",e?.name,"code:",e?.code??"N/A");process.exitCode=1;}}
