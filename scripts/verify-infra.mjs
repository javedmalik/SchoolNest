import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";

export const roles = [
  { user: "schoolnest_dev_app", db: "schoolnest_dev", other: "schoolnest_test", key: "SCHOOLNEST_DEV_APP_PASSWORD", create: false },
  { user: "schoolnest_dev_migrator", db: "schoolnest_dev", other: "schoolnest_test", key: "SCHOOLNEST_DEV_MIGRATOR_PASSWORD", create: true },
  { user: "schoolnest_test_app", db: "schoolnest_test", other: "schoolnest_dev", key: "SCHOOLNEST_TEST_APP_PASSWORD", create: false },
  { user: "schoolnest_test_migrator", db: "schoolnest_test", other: "schoolnest_dev", key: "SCHOOLNEST_TEST_MIGRATOR_PASSWORD", create: true },
];

export function readConfig(env) {
  const host = env.SCHOOLNEST_DB_HOST || "localhost";
  const port = env.SCHOOLNEST_DB_PORT || "5432";
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error("Only loopback hosts are allowed for this local verification.");
  }
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error("SCHOOLNEST_DB_PORT must be a valid TCP port.");
  }
  const passwords = {};
  for (const role of roles) {
    const value = env[role.key];
    if (typeof value !== "string" || !value.trim()) {
      throw new Error("Missing " + role.key + " in the local environment.");
    }
    passwords[role.key] = value;
  }
  if (new Set(Object.values(passwords)).size !== roles.length) {
    throw new Error("Use four different passwords for the four local database roles.");
  }
  return { host, port, passwords };
}

const probe = `SELECT json_build_object(
  'version', current_setting('server_version_num')::int / 10000,
  'db', current_database(),
  'user', current_user,
  'sessionUser', session_user,
  'encoding', current_setting('server_encoding'),
  'login', rolcanlogin,
  'superuser', rolsuper,
  'createdb', rolcreatedb,
  'createrole', rolcreaterole,
  'replication', rolreplication,
  'bypassrls', rolbypassrls,
  'connectDev', has_database_privilege(current_user, 'schoolnest_dev', 'CONNECT'),
  'connectTest', has_database_privilege(current_user, 'schoolnest_test', 'CONNECT'),
  'schemaUsage', has_schema_privilege(current_user, 'schoolnest', 'USAGE'),
  'schemaCreate', has_schema_privilege(current_user, 'schoolnest', 'CREATE'),
  'publicCreate', has_schema_privilege(current_user, 'public', 'CREATE')
) FROM pg_roles WHERE rolname = current_user;`;

export function psql(config, role, db, password, sql) {
  // Ignore inherited libpq routing/service/passfile options and do not place passwords in argv.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^PG/i.test(key) && !/^SCHOOLNEST_/i.test(key)));
  env.PGPASSWORD = password;
  env.PGCONNECT_TIMEOUT = "5";
  env.PGCLIENTENCODING = "UTF8";
  const result = spawnSync("psql", [
    "-X", "-w", "-qAt", "-v", "ON_ERROR_STOP=1",
    "-h", config.host, "-p", config.port, "-U", role.user, "-d", db, "-c", sql,
  ], { env, encoding: "utf8", timeout: 15000, windowsHide: true });
  if (result.error) throw new Error("psql could not run; check PATH, server availability and timeout.");
  return { status: result.status, stdout: result.stdout || "", stderr: result.stderr || "" };
}

function requireTrue(value, message) {
  if (!value) throw new Error(message);
}

function checkPositive(config, role, connect) {
  const r = connect(config, role, role.db, config.passwords[role.key], probe);
  requireTrue(r.status === 0, role.user + ": expected login/query failed; check local credentials, database and schema.");
  let data;
  try { data = JSON.parse(r.stdout.trim()); }
  catch { throw new Error(role.user + ": unexpected probe output."); }
  const expected = {
    version: 19, db: role.db, user: role.user, sessionUser: role.user, encoding: "UTF8",
    login: true, superuser: false, createdb: false, createrole: false, replication: false, bypassrls: false,
    connectDev: role.db === "schoolnest_dev", connectTest: role.db === "schoolnest_test",
    schemaUsage: true, schemaCreate: role.create, publicCreate: false,
  };
  for (const [key, value] of Object.entries(expected)) {
    requireTrue(data?.[key] === value, role.user + ": unexpected " + key + " privilege or configuration.");
  }
}

function checkDenied(result, pattern, label) {
  // A generic nonzero exit (e.g. network failure) is not evidence of authorization denial.
  requireTrue(result.status === 2 && pattern.test(result.stderr),
    label + ": expected specific connection rejection was not confirmed. Check server logs/language manually; no automatic PASS.");
}

export function verify(config, connect = psql, log = console.log) {
  for (const role of roles) {
    checkPositive(config, role, connect);
    log("PASS: " + role.user + " — login, version, role and schema privileges");
    checkDenied(
      connect(config, role, role.other, config.passwords[role.key], "SELECT 1;"),
      /permission denied for database|does not have CONNECT privilege/i,
      role.user + " cross-database access",
    );
    log("PASS: " + role.user + " — cross-database access denied");
    let wrong;
    do { wrong = randomUUID(); } while (wrong === config.passwords[role.key]);
    checkDenied(
      connect(config, role, role.db, wrong, "SELECT 1;"),
      /password authentication failed/i,
      role.user + " wrong password",
    );
    log("PASS: " + role.user + " — incorrect password rejected");
    checkPositive(config, role, connect);
  }
  log("PASS: PostgreSQL 19 local foundation — 12 checks. No database writes.");
  log("Redis and tenant/RLS enforcement are not part of this checkpoint.");
}

if (import.meta.main) {
  try { verify(readConfig(process.env)); }
  catch (error) {
    console.error("FAIL: " + (error instanceof Error ? error.message : "verification failed"));
    process.exitCode = 1;
  }
}
