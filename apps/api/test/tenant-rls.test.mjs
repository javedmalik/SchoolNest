import { test } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "../dist/generated/prisma/client.js";
import { scopePolicyExpression, verifyTenantRlsOwnerForced, verifyTenantRlsRuntime, verifySyntheticTenantIsolation } from "../scripts/verify-tenant-rls.mjs";

test("Prisma exposes synthetic parent and child identities, with school scoped scalar fields", () => {
  assert.equal(Prisma.ModelName.TenantRlsProbe,"TenantRlsProbe");
  assert.equal(Prisma.ModelName.TenantRlsProbeItem,"TenantRlsProbeItem");
  assert.deepEqual(Object.values(Prisma.TenantRlsProbeScalarFieldEnum),["schoolId","probeId","marker"]);
  assert.deepEqual(Object.values(Prisma.TenantRlsProbeItemScalarFieldEnum),["schoolId","itemId","probeId","marker"]);
});

test("policy verification requires matching scope predicate, not broad or missing policies", () => {
  assert.ok(scopePolicyExpression("(school_id = ( SELECT schoolnest.current_school_id() AS current_school_id))"));
  assert.ok(scopePolicyExpression("school_id = (SELECT current_school_id())"));
  for (const value of [null,"true","(school_id = (SELECT current_school_id())) OR true","school_id IS NOT NULL","school_id = school_id"])
    assert.equal(scopePolicyExpression(value),false);
});

test("FORCE RLS verification denies even partial owner bypass", async () => {
  await verifyTenantRlsOwnerForced({query:async()=>({rows:[{parent:true,child:true}]})});
  for(const row of [{parent:false,child:true},{parent:true,child:false},{}])
    await assert.rejects(verifyTenantRlsOwnerForced({query:async()=>({rows:[row]})}),/bypasses/);
});

test("dev runtime requires zero privileges and specific permission denial, not network errors", async () => {
  const good={execute:false,parent_grants:[],child_grants:[],references_grant:false,column_dml:false};
  const fake=(row,code)=>({async query(sql) {
    if(sql.includes("has_function_privilege")) return {rows:[row]};
    if(code) throw Object.assign(new Error("synthetic failure"),{code});
    return {rows:[]};
  }});
  await verifyTenantRlsRuntime(fake(good,"42501"),"dev");
  for(const bad of [{...good,execute:true},{...good,parent_grants:["SELECT"]},{...good,column_dml:true},{...good,references_grant:true}])
    await assert.rejects(verifyTenantRlsRuntime(fake(bad,"42501"),"dev"));
  await assert.rejects(verifyTenantRlsRuntime(fake(good,"08006"),"dev"));
  await assert.rejects(verifyTenantRlsRuntime(fake(good,null),"dev"));
});

const identity={db:"schoolnest_test",role:"schoolnest_test_app",session_role:"schoolnest_test_app",major:19,rolsuper:false,rolbypassrls:false};
test("RLS fixture refuses dev, owner, changed session, wrong major and bypass roles before writes", async () => {
  for (const bad of [{...identity,db:"schoolnest_dev"},{...identity,role:"schoolnest_test_migrator"},
    {...identity,session_role:"postgres"},{...identity,major:18},{...identity,rolsuper:true},{...identity,rolbypassrls:true}]) {
    const commands=[];
    await assert.rejects(verifySyntheticTenantIsolation({async query(sql) {
      commands.push(sql); return {rows:[bad]};
    }}),/authenticated PostgreSQL 19 test app/);
    assert.equal(commands.length,1);
  }
});

test("RLS fixture failure rolls back transaction without writing a commit", async () => {
  const commands=[];
  await assert.rejects(verifySyntheticTenantIsolation({async query(sql) {
    commands.push(sql);
    if(sql.includes("current_database")) return {rows:[identity]};
    if(sql.includes("current_school_id()")) return {rows:[{school_id:null}]};
    if(sql.startsWith("INSERT")) throw Object.assign(new Error("synthetic networking issue"),{code:"08006"});
    return {rows:[]};
  }}),/42501/);
  assert.equal(commands.at(-1),"ROLLBACK");
  assert.ok(commands.includes("BEGIN"));
  assert.ok(commands.includes("ROLLBACK TO SAVEPOINT rls_negative"));
  assert.ok(!commands.includes("COMMIT"));
});
