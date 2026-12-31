import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma, SchoolStatus } from "../dist/generated/prisma/client.js";
import { verifySchoolMasterRuntimeDenied, verifySyntheticSchools } from "../scripts/verify-school-master.mjs";

test("generated Prisma client exposes school fields and lifecycle values", () => {
  assert.deepEqual(Object.values(SchoolStatus), ["PENDING","ACTIVE","SUSPENDED","ARCHIVED"]);
  assert.equal(Prisma.ModelName.School, "School");
  assert.deepEqual(Object.values(Prisma.SchoolScalarFieldEnum), [
    "id","code","name","region","timezone","status","version","createdAt","updatedAt"
  ]);
});

test("registry runtime requires all ACL checks and an actual permission denial", async () => {
  const good = { table_denied:true, column_denied:true, type_denied:true };
  const fake = (acl, code) => ({
    async query(sql) {
      if (sql.includes("has_table_privilege")) return { rows:[acl] };
      if (code) throw Object.assign(new Error("synthetic driver message"), { code });
      return { rows:[] };
    },
  });
  await assert.doesNotReject(verifySchoolMasterRuntimeDenied(fake(good,"42501")));
  for (const key of Object.keys(good)) {
    await assert.rejects(verifySchoolMasterRuntimeDenied(fake({...good,[key]:false},"42501")));
  }
  await assert.rejects(verifySchoolMasterRuntimeDenied(fake(good,undefined)));
  await assert.rejects(verifySchoolMasterRuntimeDenied(fake(good,"08006")));
});

test("synthetic fixtures refuse dev, privileged role, wrong identity and wrong major before DML", async () => {
  const valid = { db:"schoolnest_test", role:"schoolnest_test_migrator", session_role:"schoolnest_test_migrator", major:19 };
  for (const identity of [
    {...valid,db:"schoolnest_dev"}, {...valid,role:"postgres",session_role:"postgres"},
    {...valid,session_role:"postgres"}, {...valid,major:18},
  ]) {
    const queries = [];
    await assert.rejects(verifySyntheticSchools({ async query(sql) {
      queries.push(sql); return { rows:[identity] };
    }}), /test migrator/);
    assert.equal(queries.length,1);
    assert.ok(queries[0].includes("current_database"));
  }
});

test("synthetic fixture transaction rolls back if a write fails; no commit path", async () => {
  const queries = [];
  await assert.rejects(verifySyntheticSchools({ async query(sql) {
    queries.push(sql);
    if (sql.includes("current_database")) return { rows:[{
      db:"schoolnest_test",role:"schoolnest_test_migrator",session_role:"schoolnest_test_migrator",major:19
    }] };
    if (sql.startsWith("INSERT")) throw new Error("synthetic insert failure");
    return { rows:[] };
  }}), /synthetic insert failure/);
  assert.ok(queries.includes("BEGIN"));
  assert.equal(queries.at(-1),"ROLLBACK");
  assert.ok(!queries.includes("COMMIT"));
});
