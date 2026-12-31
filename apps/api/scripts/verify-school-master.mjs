// No public routes, writes or unrestricted tenant client. Test-only fixture DML is
// isolated in one transaction; dev verification is catalog/ACL/read-only.
import { randomUUID } from "node:crypto";

export class SchoolMasterFailure extends Error {}
function requireTrue(condition, message) {
  if (!condition) throw new SchoolMasterFailure(message);
}

export async function verifySchoolMasterCatalog(client, expectedOwner) {
  const { rows: [r] } = await client.query(`
    SELECT pg_get_userbyid(c.relowner) AS owner, pg_get_userbyid(t.typowner) AS type_owner,
      ARRAY(SELECT e.enumlabel::text FROM pg_enum e WHERE e.enumtypid=t.oid ORDER BY e.enumsortorder) AS statuses,
      ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid=c.oid
        AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum) AS columns,
      ARRAY(SELECT con.conname::text FROM pg_constraint con WHERE con.conrelid=c.oid
        AND con.contype='c' AND con.convalidated ORDER BY con.conname::text) AS checks,
      EXISTS(SELECT 1 FROM pg_constraint con WHERE con.conrelid=c.oid AND con.contype='p'
        AND con.conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=c.oid AND attname='school_id')]) AS pk,
      EXISTS(SELECT 1 FROM pg_constraint con WHERE con.conrelid=c.oid AND con.contype='u'
        AND con.conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=c.oid AND attname='school_code')]) AS code_unique,
      EXISTS(SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee=0) AS public_table,
      EXISTS(SELECT 1 FROM aclexplode(coalesce(t.typacl,acldefault('T',t.typowner))) a WHERE a.grantee=0) AS public_type
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_type t ON t.typnamespace=n.oid AND t.typname='school_status'
    WHERE n.nspname='schoolnest' AND c.relname='schools' AND c.relkind='r'
  `);
  requireTrue(r?.owner === expectedOwner && r.type_owner === expectedOwner, "Unexpected school registry owner.");
  requireTrue(JSON.stringify(r.columns) === JSON.stringify([
    "school_id","school_code","name","region","timezone","status","version","created_at","updated_at"
  ]), "Unexpected school registry columns.");
  requireTrue(JSON.stringify(r.statuses) === JSON.stringify(["PENDING","ACTIVE","SUSPENDED","ARCHIVED"]),
    "Unexpected school lifecycle values.");
  requireTrue(JSON.stringify(r.checks) === JSON.stringify([
    "schools_code_format","schools_name_nonblank","schools_region_nonblank",
    "schools_timestamp_order","schools_timezone_nonblank","schools_version_positive"
  ]), "Missing or unvalidated school registry constraints.");
  requireTrue(r.pk && r.code_unique && !r.public_table && !r.public_type, "School key or PUBLIC privileges invalid.");
}

export async function verifySchoolMasterRuntimeDenied(client) {
  // Include column-level grants; table-level checks alone are insufficient.
  const { rows: [r] } = await client.query(`
    SELECT NOT EXISTS (
      SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p(priv)
      WHERE has_table_privilege(current_user, 'schoolnest.schools', p.priv)
    ) AS table_denied,
    NOT EXISTS (
      SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p(priv)
      WHERE has_any_column_privilege(current_user, 'schoolnest.schools', p.priv)
    ) AS column_denied,
    NOT has_type_privilege(current_user, 'schoolnest.school_status', 'USAGE') AS type_denied
  `);
  requireTrue(r?.table_denied && r.column_denied && r.type_denied, "Unexpected school registry runtime privilege.");
  let denied = false;
  try { await client.query("SELECT school_id FROM schoolnest.schools WHERE false"); }
  catch (error) { denied = error?.code === "42501"; }
  requireTrue(denied, "School registry permission denial not confirmed.");
}

// The identity check occurs on this exact connection, before beginning any DML.
// A separate dev verification path never calls this function.
export async function verifySyntheticSchools(client) {
  const { rows: [identity] } = await client.query(`
    SELECT current_database() AS db, current_user AS role, session_user AS session_role,
      current_setting('server_version_num')::int / 10000 AS major
  `);
  requireTrue(identity?.db === "schoolnest_test" && identity.role === "schoolnest_test_migrator" &&
    identity.session_role === identity.role && identity.major === 19, "Synthetic fixture requires PostgreSQL 19 test migrator.");
  const token = randomUUID();
  const code = "test-" + token;
  const other = "other-" + token;
  const insert = "INSERT INTO schoolnest.schools (school_code,name) VALUES ($1,$2) RETURNING school_id,school_code,status,timezone,version,created_at,updated_at";
  await client.query("BEGIN");
  try {
    const { rows: [first] } = await client.query(insert, [code, "Synthetic school A"]);
    const { rows: [second] } = await client.query(insert, [other, "Synthetic school B"]);
    requireTrue(first?.school_id && second?.school_id && first.school_id !== second.school_id &&
      first.school_code === code && first.status === "PENDING" && first.timezone === "Asia/Kolkata" &&
      first.version === 1 && first.created_at && first.updated_at &&
      new Date(first.created_at).getTime() === new Date(first.updated_at).getTime(), "School defaults or UUID identity invalid.");
    async function reject(sql, values, expectedCode) {
      await client.query("SAVEPOINT negative_case");
      let actual;
      try { await client.query(sql, values); }
      catch (error) { actual = error?.code; }
      finally {
        await client.query("ROLLBACK TO SAVEPOINT negative_case");
        await client.query("RELEASE SAVEPOINT negative_case");
      }
      requireTrue(actual === expectedCode, "Expected synthetic constraint rejection not confirmed (" + expectedCode + ").");
    }
    await reject(insert, [code, "Duplicate"], "23505");
    for (const bad of ["AB", "ABC", "abc--def", "-abc", "abc/", "ab", "abc "])
      await reject(insert, [bad, "Invalid code"], "23514");
    await reject(insert, ["blank-" + token, "   "], "23514");
    await reject(insert, ["null-" + token, null], "23502");
    await reject(insert, ["a".repeat(49), "Overlong code"], "22001");
    await reject("UPDATE schoolnest.schools SET region='' WHERE school_id=$1", [first.school_id], "23514");
    await reject("UPDATE schoolnest.schools SET timezone='' WHERE school_id=$1", [first.school_id], "23514");
    await reject("UPDATE schoolnest.schools SET version=0 WHERE school_id=$1", [first.school_id], "23514");
    await reject("UPDATE schoolnest.schools SET status='UNKNOWN' WHERE school_id=$1", [first.school_id], "22P02");
    await reject("UPDATE schoolnest.schools SET updated_at=created_at - interval '1 second' WHERE school_id=$1", [first.school_id], "23514");
    await reject("UPDATE schoolnest.schools SET school_id=$1 WHERE school_id=$2", [first.school_id,second.school_id], "23505");
    await client.query("UPDATE schoolnest.schools SET status='ACTIVE',version=version+1 WHERE school_id=$1", [first.school_id]);
    const { rows: [updated] } = await client.query("SELECT status,version FROM schoolnest.schools WHERE school_id=$1", [first.school_id]);
    requireTrue(updated?.status === "ACTIVE" && updated.version === 2, "Synthetic update failed.");
  } finally {
    await client.query("ROLLBACK");
  }
  const { rows: [remaining] } = await client.query(
    "SELECT EXISTS(SELECT 1 FROM schoolnest.schools WHERE school_code IN ($1,$2)) AS exists", [code,other]);
  requireTrue(remaining?.exists === false, "Synthetic fixture rollback not confirmed.");
}
