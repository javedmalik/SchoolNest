import { test } from "node:test";
import assert from "node:assert/strict";
import { readConfig, roles, verify } from "./verify-infra.mjs";

const testEnv = Object.fromEntries(roles.map((r, i) => [r.key, "synthetic-" + i]));
const config = readConfig(testEnv);
function validConnection(cfg, role, db, password) {
  if (password !== cfg.passwords[role.key]) {
    return { status: 2, stderr: "FATAL: password authentication failed", stdout: "" };
  }
  if (db !== role.db) {
    return { status: 2, stderr: "FATAL: permission denied for database", stdout: "" };
  }
  return { status: 0, stderr: "", stdout: JSON.stringify({
    version: 19, db, user: role.user, sessionUser: role.user, encoding: "UTF8",
    login: true, superuser: false, createdb: false, createrole: false, replication: false, bypassrls: false,
    connectDev: db === "schoolnest_dev", connectTest: db === "schoolnest_test",
    schemaUsage: true, schemaCreate: role.create, publicCreate: false,
  }) };
}
test("config requires all four distinct passwords", () => {
  assert.throws(() => readConfig({}), /Missing/);
  assert.throws(() => readConfig(Object.fromEntries(roles.map(r => [r.key, "same"]))), /different passwords/);
});
test("local host and port validation", () => {
  assert.throws(() => readConfig({ ...testEnv, SCHOOLNEST_DB_HOST: "prod.example.com" }), /loopback/);
  assert.throws(() => readConfig({ ...testEnv, SCHOOLNEST_DB_PORT: "65536" }), /valid TCP port/);
});
test("correct simulated PostgreSQL 19 roles pass every check", () => {
  const logs = [];
  verify(config, validConnection, s => logs.push(s));
  assert.equal(logs.filter(s => s.startsWith("PASS: schoolnest")).length, 12);
});
test("fails when cross-database access succeeds", () => {
  assert.throws(() => verify(config, (c, r, db, pass) =>
    db === r.other ? { status: 0, stdout: "1", stderr: "" } : validConnection(c, r, db, pass), () => {}), /cross-database/);
});
test("fails when wrong password is accepted", () => {
  assert.throws(() => verify(config, (c, r, db, pass) =>
    pass !== c.passwords[r.key] ? { status: 0, stdout: "1", stderr: "" } : validConnection(c, r, db, pass), () => {}), /wrong password/);
});
test("network errors are NOT authorization denials", () => {
  assert.throws(() => verify(config, (c, r, db, pass) =>
    db === r.other ? { status: 2, stdout: "", stderr: "connection refused" } : validConnection(c, r, db, pass), () => {}), /specific connection rejection/);
});
test("fails for wrong server major or app schema CREATE privilege", () => {
  for (const change of [{ version: 17 }, { schemaCreate: true }]) {
    assert.throws(() => verify(config, (c, r, db, pass) => {
      const result = validConnection(c, r, db, pass);
      if (result.status === 0) result.stdout = JSON.stringify({ ...JSON.parse(result.stdout), ...change });
      return result;
    }, () => {}), /unexpected/);
  }
});
