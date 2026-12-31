import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma, UserStatus, LoginIdentityKind, MembershipStatus } from "../dist/generated/prisma/client.js";
import { verifyIdentityMasterCatalog, verifyIdentityMasterRuntimeDenied, verifySyntheticIdentityMemberships } from "../scripts/verify-identity-master.mjs";

const owner="schoolnest_test_migrator";
const identity={db:"schoolnest_test",role:owner,session_role:owner,major:19,
  rolsuper:false,rolbypassrls:false,rolcreatedb:false,rolcreaterole:false,rolreplication:false};

test("generated client exposes global user, login identity and composite membership fields, not secrets or roles",()=>{
  assert.deepEqual(Object.values(UserStatus),["PENDING","ACTIVE","SUSPENDED","ARCHIVED"]);
  assert.deepEqual(Object.values(MembershipStatus),Object.values(UserStatus));
  assert.deepEqual(Object.values(LoginIdentityKind),["EMAIL","PHONE"]);
  assert.deepEqual(Object.values(Prisma.UserScalarFieldEnum),["id","displayName","status","version","createdAt","updatedAt"]);
  assert.deepEqual(Object.values(Prisma.LoginIdentityScalarFieldEnum),["id","userId","kind","normalizedValue","verifiedAt","createdAt","updatedAt"]);
  assert.deepEqual(Object.values(Prisma.SchoolMembershipScalarFieldEnum),["schoolId","userId","status","version","createdAt","updatedAt"]);
});

const key=(name,kind,columns,other={})=>({name,kind,columns,validated:true,deferrable:false,...other});
const check=(name)=>key(name,"c",[]);
const fk=(name,columns,target,target_columns)=>key(name,"f",columns,{target,target_columns,on_update:"r",on_delete:"r"});
function catalog(mutate=(row)=>row) {
  const columns={
    users:["user_id","display_name","status","version","created_at","updated_at"],
    login_identities:["identity_id","user_id","kind","normalized_value","verified_at","created_at","updated_at"],
    school_memberships:["school_id","user_id","status","version","created_at","updated_at"]
  };
  const constraints={
    users:[check("users_name_nonblank"),key("users_pkey","p",["user_id"]),check("users_timestamp_order"),check("users_version_positive")],
    login_identities:[
      key("login_identities_kind_value_key","u",["kind","normalized_value"]),
      key("login_identities_pkey","p",["identity_id"]),check("login_identities_timestamp_order"),
      fk("login_identities_user_fk",["user_id"],"schoolnest.users",["user_id"]),
      key("login_identities_user_kind_key","u",["user_id","kind"]),check("login_identities_value_format")
    ],
    school_memberships:[
      key("school_memberships_pkey","p",["school_id","user_id"]),
      fk("school_memberships_school_fk",["school_id"],"schoolnest.schools",["school_id"]),
      check("school_memberships_timestamp_order"),
      fk("school_memberships_user_fk",["user_id"],"schoolnest.users",["user_id"]),
      check("school_memberships_version_positive")
    ]
  };
  return {async query(sql,params){
    let rows, category;
    if(sql.includes("FROM pg_type t")) {
      category="type"; rows=[{owner,typtype:"e",owner_only:true,vals:params[0]==="login_identity_kind"?["EMAIL","PHONE"]:["PENDING","ACTIVE","SUSPENDED","ARCHIVED"]}];
    } else if(sql.includes("FROM pg_constraint k")) {
      category="constraint"; rows=constraints[params[0].split(".")[1]];
    } else if(sql.includes("FROM pg_index i")) {
      category="index"; rows=[{usable:true,columns:["user_id","school_id"]}];
    } else {
      category="table"; rows=[{owner,owner_only:true,columns_owner_only:true,columns:columns[params[0]]}];
    }
    return {rows:rows.map(row=>mutate({...row},category,params))};
  }};
}
test("catalog accepts exact owner-only tables, enum, FK and index shape",async()=>{
  await verifyIdentityMasterCatalog(catalog(),owner);
});
test("catalog rejects unexpected owner, table/column grants, enum changes",async()=>{
  for(const [category,field,value] of [
    ["type","owner_only",false],["type","vals",["ACTIVE"]],["table","owner","postgres"],
    ["table","owner_only",false],["table","columns_owner_only",false],["table","columns",["user_id"]]
  ]) {
    await assert.rejects(verifyIdentityMasterCatalog(catalog((r,c)=>c===category?{...r,[field]:value}:r),owner));
  }
});
test("catalog rejects weakened composite keys, FK actions, unvalidated constraints and index",async()=>{
  for(const mutation of [
    (r,c,p)=>c==="constraint"&&p[0].endsWith(".school_memberships")&&r.kind==="p"?{...r,columns:["user_id"]}:r,
    (r,c)=>c==="constraint"&&r.kind==="f"?{...r,on_delete:"c"}:r,
    (r,c)=>c==="constraint"?{...r,validated:false}:r,
    (r,c)=>c==="constraint"?{...r,deferrable:true}:r,
    (r,c)=>c==="index"?{...r,usable:false}:r,
    (r,c)=>c==="index"?{...r,columns:["school_id","user_id"]}:r,
  ]) await assert.rejects(verifyIdentityMasterCatalog(catalog(mutation),owner));
});

function runtime({table=true,column=true,type=true,code="42501"}={}) {
  return {async query(sql){
    if(sql.includes("has_table_privilege")) return {rows:[{table_denied:table,column_denied:column}]};
    if(sql.includes("has_type_privilege")) return {rows:[{denied:type}]};
    if(code) throw Object.assign(new Error("synthetic driver error"),{code});
    return {rows:[]};
  }};
}
test("runtime verifier requires actual permission denial for every table and enum",async()=>{
  await verifyIdentityMasterRuntimeDenied(runtime());
  for(const bad of [{table:false},{column:false},{type:false},{code:null},{code:"08006"},{code:"42P01"}])
    await assert.rejects(verifyIdentityMasterRuntimeDenied(runtime(bad)));
});

test("fixtures refuse non-test, changed role, wrong major or any elevated role before BEGIN",async()=>{
  for(const bad of [
    {db:"schoolnest_dev"},{role:"postgres",session_role:"postgres"},{session_role:"postgres"},{major:18},
    {rolsuper:true},{rolbypassrls:true},{rolcreatedb:true},{rolcreaterole:true},{rolreplication:true}
  ]) {
    const queries=[];
    await assert.rejects(verifySyntheticIdentityMemberships({async query(sql){queries.push(sql);return {rows:[{...identity,...bad}]};}},()=>{}),/test migrator/);
    assert.equal(queries.length,1);
    assert.ok(!queries.includes("BEGIN"));
  }
});
test("fixture write error rolls back and never commits",async()=>{
  const queries=[];
  await assert.rejects(verifySyntheticIdentityMemberships({async query(sql){
    queries.push(sql);
    if(sql.includes("current_database")) return {rows:[identity]};
    if(sql.startsWith("INSERT")) throw new Error("synthetic DML failure");
    return {rows:[]};
  }},()=>{}),/synthetic DML failure/);
  assert.ok(queries.includes("BEGIN"));
  assert.equal(queries.at(-1),"ROLLBACK");
  assert.ok(!queries.includes("COMMIT"));
});
