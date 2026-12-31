import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "../dist/generated/prisma/client.js";
import { verifyPasswordCredentialCatalog, verifyPasswordCredentialRuntimeDenied, verifySyntheticPasswordCredentials } from "../scripts/verify-password-credentials.mjs";

const owner="schoolnest_test_migrator";
const identity={db:"schoolnest_test",role:owner,session_role:owner,major:19,
  rolsuper:false,rolbypassrls:false,rolcreatedb:false,rolcreaterole:false,rolreplication:false};

test("generated credential model contains expected fields without moving password hash onto User",()=>{
  assert.equal(Prisma.ModelName.PasswordCredential,"PasswordCredential");
  assert.deepEqual(Object.values(Prisma.PasswordCredentialScalarFieldEnum),[
    "userId","passwordHash","passwordChangedAt","mustChangePassword","version","createdAt","updatedAt"
  ]);
  assert.ok(!Object.values(Prisma.UserScalarFieldEnum).includes("passwordHash"));
});
const field=(name,type,default_value,hash_collation=null)=>({name,type,default_value,hash_collation,required:true});
const constraint=(name,kind,columns,extra={})=>({name,kind,columns,validated:true,deferrable:false,...extra});
function catalog(mutate=(r)=>r) {
  return {async query(sql){
    let category,rows;
    if(sql.includes("FROM pg_attribute a\n    LEFT JOIN")) {
      category="column";
      rows=[
        field("user_id","uuid",null),field("password_hash","text",null,"C"),
        field("password_changed_at","timestamp(3) with time zone","CURRENT_TIMESTAMP"),
        field("must_change_password","boolean","true"),field("version","integer","1"),
        field("created_at","timestamp(3) with time zone","CURRENT_TIMESTAMP"),
        field("updated_at","timestamp(3) with time zone","CURRENT_TIMESTAMP"),
      ];
    } else if(sql.includes("FROM pg_constraint k")){
      category="constraint";
      rows=[
        constraint("password_credentials_hash_profile","c",["password_hash"]),
        constraint("password_credentials_pkey","p",["user_id"]),
        constraint("password_credentials_timestamp_order","c",[]),
        constraint("password_credentials_user_fk","f",["user_id"],{
          target:"schoolnest.users",target_columns:["user_id"],on_update:"r",on_delete:"r"
        }),
        constraint("password_credentials_version_positive","c",["version"]),
      ];
    } else {
      category="table"; rows=[{owner,owner_only:true,columns_owner_only:true,closed_control_plane:true}];
    }
    return {rows:rows.map(r=>mutate({...r},category))};
  }};
}
test("credential catalog accepts exact owner-only metadata, defaults and restricted FK",async()=>{
  await verifyPasswordCredentialCatalog(catalog(),owner);
});
test("credential catalog denies drift in owner, grants, required fields, defaults or hash collation",async()=>{
  for(const [category,field,value,name] of [
    ["table","owner","postgres"],["table","owner_only",false],["table","columns_owner_only",false],
    ["table","closed_control_plane",false],["column","required",false,"password_hash"],
    ["column","hash_collation","default","password_hash"],["column","type","varchar","password_hash"],
    ["column","default_value","false","must_change_password"],["column","default_value","'default'","password_hash"]
  ]) await assert.rejects(verifyPasswordCredentialCatalog(catalog((r,c)=>
    c===category&&(!name||r.name===name)?{...r,[field]:value}:r),owner));
});
test("credential catalog rejects weakened FK, keys, and unvalidated checks",async()=>{
  for(const mutate of [
    (r,c)=>c==="constraint"&&r.kind==="f"?{...r,on_delete:"c"}:r,
    (r,c)=>c==="constraint"&&r.kind==="f"?{...r,target:"schoolnest.schools"}:r,
    (r,c)=>c==="constraint"&&r.kind==="p"?{...r,columns:["password_hash"]}:r,
    (r,c)=>c==="constraint"&&r.kind==="c"?{...r,validated:false}:r,
    (r,c)=>c==="constraint"&&r.kind==="f"?{...r,deferrable:true}:r,
    (r,c)=>c==="constraint"&&r.name==="password_credentials_hash_profile"?{...r,name:"wrong_check"}:r,
  ]) await assert.rejects(verifyPasswordCredentialCatalog(catalog(mutate),owner));
});
function runtime({table=true,column=true,code="42501"}={}) {
  return {async query(sql){
    if(sql.includes("has_table_privilege")) return {rows:[{table_denied:table,column_denied:column}]};
    assert.equal(sql,"SELECT password_hash FROM schoolnest.password_credentials WHERE false");
    if(code) throw Object.assign(new Error("synthetic driver message"),{code});
    return {rows:[]};
  }};
}
test("runtime verifier requires both ACL denials and real hash read permission denial",async()=>{
  await verifyPasswordCredentialRuntimeDenied(runtime());
  for(const bad of [{table:false},{column:false},{code:null},{code:"08006"},{code:"42P01"}])
    await assert.rejects(verifyPasswordCredentialRuntimeDenied(runtime(bad)));
});
test("credential fixture refuses dev, wrong role, version or elevated role before DML",async()=>{
  for(const bad of [
    {db:"schoolnest_dev"},{role:"postgres",session_role:"postgres"},{session_role:"postgres"},
    {major:18},{rolsuper:true},{rolbypassrls:true},{rolcreatedb:true},{rolcreaterole:true},{rolreplication:true}
  ]) {
    const queries=[];
    await assert.rejects(verifySyntheticPasswordCredentials({async query(sql){queries.push(sql);return {rows:[{...identity,...bad}]};}},()=>{}),/test migrator/);
    assert.equal(queries.length,1);
    assert.ok(!queries.includes("BEGIN"));
  }
});
test("credential fixture rolls back on insert error and has no commit path or success log",async()=>{
  const queries=[],logs=[];
  await assert.rejects(verifySyntheticPasswordCredentials({async query(sql){
    queries.push(sql);
    if(sql.includes("current_database")) return {rows:[identity]};
    if(sql.startsWith("INSERT")) throw new Error("synthetic DML failure");
    return {rows:[]};
  }},line=>logs.push(line)),/synthetic DML failure/);
  assert.ok(queries.includes("BEGIN"));
  assert.equal(queries.at(-1),"ROLLBACK");
  assert.ok(!queries.includes("COMMIT"));
  assert.deepEqual(logs,[]);
});
