import { randomUUID } from "node:crypto";

export class TenantRlsFailure extends Error {}
function requireTrue(ok, message) {
  if (!ok) throw new TenantRlsFailure(message);
}

const parent = "schoolnest.tenant_rls_probes";
const child = "schoolnest.tenant_rls_probe_items";
const scopeSql = "SELECT set_config('schoolnest.school_id', $1, true)";
const scopeValue = "SELECT schoolnest.current_school_id() AS school_id";
const parentInsert =
  "INSERT INTO schoolnest.tenant_rls_probes (school_id,probe_id,marker) VALUES ($1,$2,$3)";
const childInsert =
  "INSERT INTO schoolnest.tenant_rls_probe_items (school_id,item_id,probe_id,marker) VALUES ($1,$2,$3,$4)";
const dml = ["SELECT", "INSERT", "UPDATE", "DELETE"];
const privileges = [...dml, "TRUNCATE", "REFERENCES", "TRIGGER", "MAINTAIN"];

export function scopePolicyExpression(expr) {
  // pg_get_expr can render extra parentheses, aliases and qualified names.
  if (typeof expr !== "string") return false;
  const normalized = expr
    .toLowerCase()
    .replace(/\s+/g, "")
    .replaceAll("schoolnest.", "")
    .replace(/[()]/g, "");
  return (
    normalized === "school_id=selectcurrent_school_idascurrent_school_id" ||
    normalized === "school_id=selectcurrent_school_id"
  );
}

export async function verifyTenantRlsCatalog(client, owner, appRole) {
  const { rows } = await client.query(`
    SELECT c.relname AS name, pg_get_userbyid(c.relowner) AS owner,
      c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
      p.polname AS policy, p.polcmd AS cmd, p.polpermissive AS permissive,
      ARRAY(SELECT pg_get_userbyid(role_oid)::text FROM unnest(p.polroles) role_oid) AS roles,
      pg_get_expr(p.polqual,p.polrelid) AS using_expr,
      pg_get_expr(p.polwithcheck,p.polrelid) AS check_expr,
      EXISTS(SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee=0) AS public_table,
      EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND a.attacl IS NOT NULL) AS explicit_column_acl
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_policy p ON p.polrelid=c.oid
    WHERE n.nspname='schoolnest' AND c.relkind='r'
      AND c.relname IN ('tenant_rls_probes','tenant_rls_probe_items')
    ORDER BY c.relname
  `);
  requireTrue(
    rows.length === 2 && new Set(rows.map((r) => r.name)).size === 2,
    "Expected exactly one policy per synthetic RLS table.",
  );
  for (const r of rows) {
    requireTrue(
      r.owner === owner &&
        r.enabled &&
        r.forced &&
        r.policy === "tenant_scope" &&
        r.cmd === "*" &&
        r.permissive &&
        JSON.stringify(r.roles) === JSON.stringify([appRole]) &&
        scopePolicyExpression(r.using_expr) &&
        scopePolicyExpression(r.check_expr) &&
        !r.public_table &&
        !r.explicit_column_acl,
      "Unexpected RLS policy, ownership or PUBLIC/column ACL.",
    );
  }
  const {
    rows: [fn],
  } = await client.query(`
    SELECT pg_get_userbyid(p.proowner) AS owner, p.prosecdef AS definer, p.provolatile AS volatility,
      p.proconfig AS config, p.pronargs AS nargs, p.prorettype='uuid'::regtype AS uuid_result,
      EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0) AS public_execute
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='schoolnest' AND p.proname='current_school_id' AND p.pronargs=0
  `);
  requireTrue(
    fn?.owner === owner &&
      !fn.definer &&
      fn.volatility === "s" &&
      fn.nargs === 0 &&
      fn.uuid_result &&
      JSON.stringify(fn.config) ===
        JSON.stringify(["search_path=pg_catalog"]) &&
      !fn.public_execute,
    "Unexpected tenant context function security.",
  );
  const {
    rows: [keys],
  } = await client.query(`
    SELECT
      EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='schoolnest.tenant_rls_probes'::regclass
        AND conname='tenant_rls_probes_pkey' AND contype='p' AND conkey=ARRAY[1,2]::smallint[]) AS parent_pk,
      EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='schoolnest.tenant_rls_probe_items'::regclass
        AND conname='tenant_rls_probe_items_pkey' AND contype='p' AND conkey=ARRAY[1,2]::smallint[]) AS child_pk,
      EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='schoolnest.tenant_rls_probe_items'::regclass
        AND conname='tenant_rls_probe_items_parent_fk' AND contype='f' AND convalidated
        AND confrelid='schoolnest.tenant_rls_probes'::regclass
        AND conkey=ARRAY[1,3]::smallint[] AND confkey=ARRAY[1,2]::smallint[]
        AND confupdtype='r' AND confdeltype='r' AND NOT condeferrable) AS scoped_fk,
      EXISTS(SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
        WHERE i.indrelid='schoolnest.tenant_rls_probe_items'::regclass
          AND c.relname='tenant_rls_probe_items_parent_idx' AND i.indisvalid AND i.indisready
          AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indkey::text='1 3') AS scoped_index
  `);
  requireTrue(
    keys?.parent_pk && keys.child_pk && keys.scoped_fk && keys.scoped_index,
    "Tenant composite key, foreign key or supporting index missing.",
  );
}

async function expectDenied(client, sql, values, code, message) {
  let actual;

  try {
    await client.query(sql, values);
  } catch (error) {
    actual = error?.code;
  }

  requireTrue(
    actual === code,
    message +
      " | Expected SQLSTATE: " +
      code +
      " | Actual SQLSTATE: " +
      (actual ?? "NONE") +
      " | Statement: " +
      sql,
  );
}

export async function verifyTenantRlsRuntime(client, target) {
  requireTrue(
    target === "test" || target === "dev",
    "Invalid RLS verifier target.",
  );
  const {
    rows: [r],
  } = await client.query(
    `
    SELECT has_function_privilege(current_user,'schoolnest.current_school_id()','EXECUTE') AS execute,
      ARRAY(SELECT priv FROM unnest($1::text[]) AS p(priv)
        WHERE has_table_privilege(current_user,'schoolnest.tenant_rls_probes',priv)) AS parent_grants,
      ARRAY(SELECT priv FROM unnest($1::text[]) AS p(priv)
        WHERE has_table_privilege(current_user,'schoolnest.tenant_rls_probe_items',priv)) AS child_grants,
      (has_any_column_privilege(current_user,'schoolnest.tenant_rls_probes','REFERENCES') OR
       has_any_column_privilege(current_user,'schoolnest.tenant_rls_probe_items','REFERENCES')) AS references_grant,
      (has_any_column_privilege(current_user,'schoolnest.tenant_rls_probes','SELECT, INSERT, UPDATE') OR
       has_any_column_privilege(current_user,'schoolnest.tenant_rls_probe_items','SELECT, INSERT, UPDATE')) AS column_dml
  `,
    [privileges],
  );
  const expected = target === "test" ? dml : [];
  requireTrue(
    r?.execute === (target === "test") &&
      !r.references_grant &&
      r.column_dml === (target === "test") &&
      JSON.stringify(r.parent_grants) === JSON.stringify(expected) &&
      JSON.stringify(r.child_grants) === JSON.stringify(expected),
    "Unexpected synthetic-table runtime grants.",
  );
  if (target === "dev") {
    for (const relation of [parent, child])
      await expectDenied(
        client,
        "SELECT * FROM " + relation + " WHERE false",
        [],
        "42501",
        "Dev runtime read not denied.",
      );
    await expectDenied(
      client,
      scopeValue,
      [],
      "42501",
      "Dev context function access not denied.",
    );
  } else {
    const {
      rows: [value],
    } = await client.query(scopeValue);
    requireTrue(
      value?.school_id === null,
      "New test runtime connection has unexpected tenant context.",
    );
  }
}

export async function verifyTenantRlsOwnerForced(client) {
  // No applicable owner policy even with a forged context. No data changes.
  const {
    rows: [r],
  } = await client.query(`
    SELECT row_security_active('schoolnest.tenant_rls_probes'::regclass) AS parent,
      row_security_active('schoolnest.tenant_rls_probe_items'::regclass) AS child
  `);
  requireTrue(
    r?.parent && r.child,
    "Migrator owner unexpectedly bypasses FORCE RLS.",
  );
}

export async function verifySyntheticTenantIsolation(client, log = () => {}) {
  // Guard the exact authenticated runtime connection before transaction or writes.
  const {
    rows: [id],
  } = await client.query(`
    SELECT current_database() AS db,current_user AS role,session_user AS session_role,
      current_setting('server_version_num')::int/10000 AS major,
      rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user
  `);
  requireTrue(
    id?.db === "schoolnest_test" &&
      id.role === "schoolnest_test_app" &&
      id.session_role === id.role &&
      id.major === 19 &&
      !id.rolsuper &&
      !id.rolbypassrls,
    "RLS fixtures require the authenticated PostgreSQL 19 test app role.",
  );
  const a = randomUUID(),
    b = randomUUID(),
    shared = randomUUID(),
    bOnly = randomUUID(),
    item = randomUUID();
  const scope = (value) => client.query(scopeSql, [value]);
  const readScope = async () =>
    (await client.query(scopeValue)).rows[0]?.school_id;
  const select = async (table) =>
    (
      await client.query(
        "SELECT school_id,marker FROM " +
          table +
          " WHERE school_id IN ($1,$2) ORDER BY marker",
        [a, b],
      )
    ).rows;
  async function reject(sql, values, code) {
    await client.query("SAVEPOINT rls_negative");
    try {
      await expectDenied(
        client,
        sql,
        values,
        code,
        "Expected SQLSTATE " + code + " not confirmed.",
      );
    } finally {
      await client.query("ROLLBACK TO SAVEPOINT rls_negative");
      await client.query("RELEASE SAVEPOINT rls_negative");
    }
  }
  async function outsideCount(table) {
    return (await select(table)).length;
  }
  requireTrue(
    (await readScope()) === null,
    "Unexpected tenant scope before transaction.",
  );
  await client.query("BEGIN");
  try {
    requireTrue(
      (await outsideCount(parent)) === 0 && (await outsideCount(child)) === 0,
      "Missing tenant context exposed rows.",
    );
    await reject(parentInsert, [a, shared, 1], "42501");
    for (const bad of [
      "",
      "invalid",
      " " + a,
      "ABCDEFAB-1234-1234-1234-123456789ABC",
    ]) {
      await scope(bad);
      requireTrue(
        (await readScope()) === null && (await outsideCount(parent)) === 0,
        "Invalid tenant context was accepted.",
      );
      await reject(parentInsert, [a, shared, 1], "42501");
    }
    log("PASS: test — missing and malformed tenant context denied");
    await scope(a);
    requireTrue((await readScope()) === a, "Tenant A context not established.");
    await client.query(parentInsert, [a, shared, 1]);
    await client.query(childInsert, [a, item, shared, 2]);
    await reject(parentInsert, [a, shared, 1], "23505");
    await reject(parentInsert, [b, shared, 1], "42501");
    await reject(childInsert, [b, item, shared, 1], "42501");
    await reject(
      "UPDATE " +
        parent +
        " SET school_id=$1 WHERE school_id=$2 AND probe_id=$3",
      [b, a, shared],
      "42501",
    );
    await reject(
      "UPDATE " + child + " SET school_id=$1 WHERE school_id=$2 AND item_id=$3",
      [b, a, item],
      "42501",
    );
    await scope(b);
    await client.query(parentInsert, [b, shared, 3]);
    await client.query(parentInsert, [b, bOnly, 4]);
    await client.query(childInsert, [b, item, shared, 5]);
    requireTrue(
      (await select(parent)).length === 2 &&
        (await select(child)).length === 1 &&
        (await select(child))[0].school_id === b,
      "Tenant B did not see only its own rows.",
    );
    // Rows now exist: prove deny-by-default on both tables and a valid but unrelated UUID.
    for (const missing of ["", "malformed", randomUUID()]) {
      await scope(missing);
      requireTrue(
        (await outsideCount(parent)) === 0 && (await outsideCount(child)) === 0,
        "Unscoped or unrelated context exposed populated rows.",
      );
      const u = await client.query(
        "UPDATE " + parent + " SET marker=9 WHERE school_id=$1",
        [a],
      );
      const d = await client.query(
        "DELETE FROM " + child + " WHERE school_id=$1",
        [a],
      );
      requireTrue(
        u.rowCount === 0 && d.rowCount === 0,
        "Unscoped or unrelated context modified rows.",
      );
      await reject(parentInsert, [a, randomUUID(), 1], "42501");
    }
    await scope(a);
    const pa = await select(parent),
      ca = await select(child);
    requireTrue(
      pa.length === 1 &&
        pa[0].school_id === a &&
        pa[0].marker === 1 &&
        ca.length === 1 &&
        ca[0].school_id === a &&
        ca[0].marker === 2,
      "Tenant A saw incorrect rows.",
    );
    for (const table of [parent, child]) {
      const u = await client.query(
        "UPDATE " + table + " SET marker=9 WHERE school_id=$1",
        [b],
      );
      const d = await client.query(
        "DELETE FROM " + table + " WHERE school_id=$1",
        [b],
      );
      requireTrue(
        u.rowCount === 0 && d.rowCount === 0,
        "Foreign tenant UPDATE or DELETE affected rows.",
      );
    }
    const u = await client.query(
      "UPDATE " + child + " SET marker=6 WHERE school_id=$1 AND item_id=$2",
      [a, item],
    );
    requireTrue(u.rowCount === 1, "Own-tenant update was denied.");
    await reject(childInsert, [a, randomUUID(), bOnly, 7], "23503");
    await reject(
      "UPDATE " + child + " SET probe_id=$1 WHERE school_id=$2 AND item_id=$3",
      [bOnly, a, item],
      "23503",
    );
    await reject(
      "DELETE FROM " + parent + " WHERE school_id=$1 AND probe_id=$2",
      [a, shared],
      "23001",
    );
    log(
      "PASS: test — tenant-scoped composite keys, cross-school FK and WITH CHECK enforced",
    );
    const d = await client.query(
      "DELETE FROM " + child + " WHERE school_id=$1 AND item_id=$2",
      [a, item],
    );
    requireTrue(d.rowCount === 1, "Own-tenant delete was denied.");
    await scope(b);
    const pb = await select(parent),
      cb = await select(child);
    requireTrue(
      pb.length === 2 &&
        pb.every((row) => row.school_id === b) &&
        pb[0].marker === 3 &&
        pb[1].marker === 4 &&
        cb.length === 1 &&
        cb[0].school_id === b &&
        cb[0].marker === 5,
      "Foreign tenant rows changed.",
    );
    log(
      "PASS: test — own CRUD allowed; foreign SELECT, UPDATE and DELETE isolated",
    );
    await client.query("SAVEPOINT rls_off");
    try {
      await client.query("SET LOCAL row_security=off");
      await expectDenied(
        client,
        "SELECT * FROM " + parent,
        [],
        "42501",
        "row_security=off unexpectedly bypassed RLS.",
      );
    } finally {
      await client.query("ROLLBACK TO SAVEPOINT rls_off");
      await client.query("RELEASE SAVEPOINT rls_off");
    }
    log("PASS: test — runtime cannot disable row-level enforcement");
  } finally {
    await client.query("ROLLBACK");
  }
  requireTrue(
    (await readScope()) === null,
    "Tenant context survived rollback.",
  );
  // Prove cleanup under each valid scope, not merely through a default-deny query.
  for (const tenant of [a, b]) {
    await client.query("BEGIN");
    try {
      await scope(tenant);
      requireTrue(
        (await outsideCount(parent)) === 0 && (await outsideCount(child)) === 0,
        "Synthetic fixture rollback not confirmed.",
      );
    } finally {
      await client.query("ROLLBACK");
    }
  }
  // Read-only commit: verify transaction-local context does not leak on reuse.
  await client.query("BEGIN");
  try {
    await scope(a);
    requireTrue(
      (await readScope()) === a,
      "Read-only context not established.",
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
  requireTrue((await readScope()) === null, "Tenant context survived commit.");
  log(
    "PASS: test — rollback cleanup and same-connection context reset after commit/rollback",
  );
}
