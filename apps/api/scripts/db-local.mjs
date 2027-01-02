import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { readConfig, roles } from "../../../scripts/verify-infra.mjs";
import { createDatabase } from "../src/infrastructure/database/database.ts";
import { SchoolMasterFailure, verifySchoolMasterCatalog, verifySchoolMasterRuntimeDenied, verifySyntheticSchools } from "./verify-school-master.mjs";

import { TenantRlsFailure, verifyTenantRlsCatalog, verifyTenantRlsOwnerForced, verifyTenantRlsRuntime, verifySyntheticTenantIsolation } from "./verify-tenant-rls.mjs";

import { PrismaTenantFailure, verifyPrismaTenantContext } from "./verify-prisma-tenant-context.mjs";

import { IdentityMasterFailure, verifyIdentityMasterCatalog, verifyIdentityMasterRuntimeDenied, verifySyntheticIdentityMemberships } from "./verify-identity-master.mjs";

import { PasswordCredentialFailure, verifyPasswordCredentialCatalog, verifyPasswordCredentialRuntimeDenied, verifySyntheticPasswordCredentials } from "./verify-password-credentials.mjs";

import { verifyAuthCatalog } from "./verify-auth-catalog.mjs";
import { verifyAdministrationCatalog } from "./verify-administration-catalog.mjs";

const cli = fileURLToPath(new URL("../node_modules/prisma/build/index.js", import.meta.url));
export function selectTarget(target, kind, config) {
  if (!["dev", "test"].includes(target) || !["app", "migrator"].includes(kind))
    throw new Error("Expected local dev/test target and app/migrator role.");
  const role = roles.find(r => r.user === "schoolnest_" + target + "_" + kind);
  return {
    host: config.host, port: Number(config.port), database: role.db,
    user: role.user, password: config.passwords[role.key], ssl: false,
    connectionTimeoutMillis: 5_000, statement_timeout: 5_000, query_timeout: 6_000,
  };
}

export function migrationUrl(connection) {
  const url = new URL("postgresql://localhost");
  url.hostname = connection.host === "::1" ? "[::1]" : connection.host;
  url.port = String(connection.port);
  // encodeURIComponent also escapes literal percent sequences rather than interpreting them.
  url.username = encodeURIComponent(connection.user);
  url.password = encodeURIComponent(connection.password);
  url.pathname = "/" + connection.database;
  url.searchParams.set("schema", "schoolnest");
  url.searchParams.set("sslmode", "disable");
  url.searchParams.set("connect_timeout", "5");
  return url.href;
}

class SafeFailure extends Error {}
function requireTrue(value, message) {
  if (!value) throw new SafeFailure(message);
}
async function withConnection(connection, operation) {
  const client = new pg.Client(connection);
  try {
    await client.connect();
    return await operation(client);
  } finally { await client.end(); }
}
async function verifyIdentity(connection, isMigrator) {
  await withConnection(connection, async client => {
    const { rows: [r] } = await client.query(`
      SELECT current_database() AS db, current_user AS role, session_user AS session_role,
        current_setting('server_version_num')::integer / 10000 AS major,
        current_setting('server_encoding') AS encoding,
        rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls,
        has_schema_privilege(current_user, 'schoolnest', 'USAGE') AS usage,
        has_schema_privilege(current_user, 'schoolnest', 'CREATE') AS can_create,
        has_schema_privilege(current_user, 'public', 'CREATE') AS public_create,
        has_database_privilege(current_user, current_database(), 'CREATE') AS db_create,
        has_database_privilege(current_user, CASE current_database() WHEN 'schoolnest_dev'
          THEN 'schoolnest_test' ELSE 'schoolnest_dev' END, 'CONNECT') AS cross_connect,
        (SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname='schoolnest') AS owner
      FROM pg_roles WHERE rolname=current_user`);
    requireTrue(r?.db === connection.database && r.role === connection.user &&
      r.session_role === connection.user && r.major === 19 && r.encoding === "UTF8" &&
      r.rolcanlogin && !r.rolsuper && !r.rolcreatedb && !r.rolcreaterole && !r.rolreplication &&
      !r.rolbypassrls && r.usage && r.can_create === isMigrator && !r.public_create &&
      !r.db_create && !r.cross_connect &&
      r.owner === connection.database + "_migrator", "Unexpected server, role or schema privileges.");
  });
}
function runPrisma(command, connection) {
  // Never pass a secret via command-line arguments. Do not forward other local secrets.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(PG|SCHOOLNEST_|DATABASE_URL|DIRECT_URL|SHADOW_DATABASE_URL|PRISMA_)/i.test(key)));
  Object.assign(env, {
    SCHOOLNEST_MIGRATION_URL: migrationUrl(connection),
    CHECKPOINT_DISABLE: "1", PRISMA_HIDE_UPDATE_MESSAGE: "1",
  });
  const r = spawnSync(process.execPath, [cli, "migrate", command], {
    env, cwd: fileURLToPath(new URL("../", import.meta.url)), encoding: "utf8", windowsHide: true, timeout: 120_000, maxBuffer: 1024 * 1024,
  });
  if (r.error || r.status !== 0) {
    const code = (r.stderr ?? "").match(/\bP\d{4}\b/)?.[0];
    throw new SafeFailure("Prisma migrate " + command + " failed" + (code ? " (" + code + ")" : "") +
      ". Stop; review database state before retrying.");
  }
  console.log("PASS: Prisma migrate " + command + " — " + connection.database);
}
async function verify(target, config) {
  const app = selectTarget(target, "app", config);
  const migrator = selectTarget(target, "migrator", config);
  await verifyIdentity(app, false);
  await verifyIdentity(migrator, true);
  console.log("PASS: " + target + " — PostgreSQL 19 identities and isolation");
  runPrisma("status", migrator);
  // Check the exact applied migration bytes, not just its name.
  await withConnection(migrator, async client => {
    for (const name of ["20261230000100_database_foundation", "20261230000200_school_master", "20261231000100_tenant_rls_foundation", "20261231000200_identity_membership_foundation", "20261231000300_password_credential_foundation", "20261231000400_auth_sessions_rbac", "20270101000100_administration"]) {
      const expected = createHash("sha256").update(readFileSync(
        new URL("../prisma/migrations/" + name + "/migration.sql", import.meta.url))).digest("hex");
      const { rows } = await client.query(
        `SELECT checksum FROM schoolnest._prisma_migrations
         WHERE migration_name=$1 AND finished_at IS NOT NULL AND rolled_back_at IS NULL`, [name]);
      requireTrue(rows.length === 1 && rows[0].checksum === expected, "Applied migration checksum mismatch: " + name);
    }
    await verifySchoolMasterCatalog(client, migrator.user);
    console.log("PASS: " + target + " — school registry schema, keys, lifecycle and PUBLIC privileges");
    await verifyTenantRlsCatalog(client, migrator.user, app.user);
    await verifyTenantRlsOwnerForced(client);
    console.log("PASS: " + target + " — RLS policies, FORCE owner enforcement, function and composite keys/FK/index");
    await verifyIdentityMasterCatalog(client, migrator.user);
    console.log("PASS: " + target + " — identity and membership catalog, keys, enums, indexes and owner-only grants");
    await verifyPasswordCredentialCatalog(client, migrator.user);
    await verifyAuthCatalog(client, app.user, target === "test");
    await verifyAdministrationCatalog(client,app.user,target==="test");
    console.log("PASS: " + target + " — authentication catalog ACL boundary");
    console.log("PASS: " + target + " — credential catalog, keys, defaults and owner-only grants");
    if (target === "test") {
      await verifySyntheticPasswordCredentials(client);
      await verifySyntheticIdentityMemberships(client);
      await verifySyntheticSchools(client);
      console.log("PASS: test — synthetic school defaults, constraints and rollback");
    }
  });
  const db = createDatabase(app);
  try {
    requireTrue(await db.check(), "Prisma typed foundation query failed.");
    console.log("PASS: " + target + " — Prisma adapter and typed foundation row");
  } finally { await db.close(); }
  await withConnection(app, async client => {
    for (const privilege of ["INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) {
      const { rows: [r] } = await client.query(
        "SELECT has_table_privilege(current_user, 'schoolnest.database_foundation', $1) AS allowed",
        [privilege]);
      requireTrue(r?.allowed === false, "Unexpected foundation privilege: " + privilege);
    }
    const { rows: [owner] } = await client.query(`
      SELECT pg_get_userbyid(c.relowner) AS owner FROM pg_class c
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='schoolnest' AND c.relname='database_foundation'`);
    requireTrue(owner?.owner === migrator.user, "Unexpected foundation table owner.");
    for (const privilege of ["SELECT","INSERT","UPDATE","DELETE","TRUNCATE","REFERENCES","TRIGGER"]) {
      const { rows: [r] } = await client.query(
        "SELECT has_table_privilege(current_user, 'schoolnest._prisma_migrations', $1) AS allowed",
        [privilege]);
      requireTrue(r?.allowed === false, "Unexpected migration history privilege: " + privilege);
    }
    let denied = false;
    try { await client.query("SELECT 1 FROM schoolnest._prisma_migrations LIMIT 1"); }
    catch (error) { denied = error?.code === "42501"; }
    requireTrue(denied, "Expected migration history permission denial not confirmed.");
    await verifySchoolMasterRuntimeDenied(client);
    console.log("PASS: " + target + " — school registry denied to runtime (table, column, type and actual query)");
    await verifyIdentityMasterRuntimeDenied(client);
    console.log("PASS: " + target + " — identity and membership runtime table, column and enum access denied");
    await verifyPasswordCredentialRuntimeDenied(client);
    console.log("PASS: " + target + " — credential runtime table, column and password hash access denied");
    await verifyTenantRlsRuntime(client, target);
    console.log("PASS: " + target + " — synthetic RLS runtime privilege boundary");
    if (target === "test") await verifySyntheticTenantIsolation(client, console.log);
  });
  console.log("PASS: " + target + " — runtime read-only privileges and migration history denied");
  if (target === "test") await verifyPrismaTenantContext(app);
}
async function main() {
  const [command, target, extra] = process.argv.slice(2);
  requireTrue(!extra && ["migrate", "verify"].includes(command) && ["dev", "test"].includes(target),
    "Expected migrate|verify dev|test.");
  const config = readConfig(process.env);
  if (command === "migrate") {
    // Re-check test migration status and privileges before any dev migration.
    if (target === "dev") {
      requireTrue(process.env.SCHOOLNEST_ADMIN_DEV_MIGRATION_APPROVED === "YES", "Phase 01F development migration is gated; complete test acceptance first.");
      await verify("test", config);
    }
    const migrator = selectTarget(target, "migrator", config);
    await verifyIdentity(migrator, true);
    await verifyIdentity(selectTarget(target, "app", config), false);
    runPrisma("deploy", migrator);
  }
  await verify(target, config);
  console.log("PASS: Phase 01F authentication " + target + " database foundation");
}

if (import.meta.main) {
  try { await main(); }
  catch (error) {
    // Do not expose arbitrary pg/Prisma error messages, SQL, connection URL or credentials.
    console.error("FAIL: Phase 01F authentication local database operation. Check credentials, PostgreSQL 19, role grants, and migration state.");
    if (error instanceof SafeFailure || error instanceof SchoolMasterFailure || error instanceof TenantRlsFailure || error instanceof PrismaTenantFailure || error instanceof IdentityMasterFailure || error instanceof PasswordCredentialFailure) console.error(error.message);
    if (error?.code && /^[0-9A-Z]{5}$/.test(error.code)) console.error("Database error code: " + error.code);
    process.exitCode = 1;
  }
}
