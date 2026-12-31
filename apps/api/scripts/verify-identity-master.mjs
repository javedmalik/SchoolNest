// Global identity control plane: local catalog/ACL verification, rollback-only
// fixtures on the test owner. Never pass credentials, contact values or raw
// driver errors to the logs. The dev runtime is denied, exactly like test.
import { randomUUID, randomInt } from "node:crypto";

export class IdentityMasterFailure extends Error {}
function requireTrue(condition, message) {
  if (!condition) throw new IdentityMasterFailure(message);
}
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);

const tables = {
  users: {
    columns: ["user_id","display_name","status","version","created_at","updated_at"],
    pk: ["user_id"], unique: [],
    checks: ["users_name_nonblank","users_timestamp_order","users_version_positive"],
    fks: [],
  },
  login_identities: {
    columns: ["identity_id","user_id","kind","normalized_value","verified_at","created_at","updated_at"],
    pk: ["identity_id"], unique: [["kind","normalized_value"],["user_id","kind"]],
    checks: ["login_identities_timestamp_order","login_identities_value_format"],
    fks: [{name:"login_identities_user_fk",columns:["user_id"],target:"schoolnest.users",target_columns:["user_id"],on_update:"r",on_delete:"r"}],
  },
  school_memberships: {
    columns: ["school_id","user_id","status","version","created_at","updated_at"],
    pk: ["school_id","user_id"], unique: [],
    checks: ["school_memberships_timestamp_order","school_memberships_version_positive"],
    fks: [
      {name:"school_memberships_school_fk",columns:["school_id"],target:"schoolnest.schools",target_columns:["school_id"],on_update:"r",on_delete:"r"},
      {name:"school_memberships_user_fk",columns:["user_id"],target:"schoolnest.users",target_columns:["user_id"],on_update:"r",on_delete:"r"},
    ],
  },
};
const lifecycle = ["PENDING","ACTIVE","SUSPENDED","ARCHIVED"];
const types = { user_status:lifecycle, login_identity_kind:["EMAIL","PHONE"], membership_status:lifecycle };

export async function verifyIdentityMasterCatalog(client, expectedOwner) {
  for (const [type, values] of Object.entries(types)) {
    const {rows:[r]} = await client.query(`
      SELECT pg_get_userbyid(t.typowner) AS owner, t.typtype,
        ARRAY(SELECT e.enumlabel::text FROM pg_enum e WHERE e.enumtypid=t.oid ORDER BY e.enumsortorder) AS vals,
        NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(t.typacl,acldefault('T',t.typowner))) a
          WHERE a.grantee<>t.typowner) AS owner_only
      FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
      WHERE n.nspname='schoolnest' AND t.typname=$1
    `,[type]);
    requireTrue(r?.owner===expectedOwner && r.typtype==="e" && r.owner_only===true && same(r.vals,values),
      "Identity enum ownership, values or grants invalid: "+type);
  }
  for (const [table, spec] of Object.entries(tables)) {
    const {rows:[r]} = await client.query(`
      SELECT pg_get_userbyid(c.relowner) AS owner,
        ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0
          AND NOT a.attisdropped ORDER BY a.attnum) AS columns,
        NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee<>c.relowner) AS owner_only,
        NOT EXISTS (SELECT 1 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) acl
          WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped AND acl.grantee<>c.relowner) AS columns_owner_only
      FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid
      WHERE n.nspname='schoolnest' AND c.relname=$1 AND c.relkind='r'
    `,[table]);
    requireTrue(r?.owner===expectedOwner && r.owner_only===true && r.columns_owner_only===true &&
      same(r.columns,spec.columns), "Identity table ownership, columns or grants invalid: "+table);
    const {rows:constraints} = await client.query(`
      SELECT k.conname::text AS name, k.contype::text AS kind, k.convalidated AS validated,
        k.condeferrable AS deferrable,
        ARRAY(SELECT a.attname::text FROM unnest(k.conkey) WITH ORDINALITY AS x(num,ord)
          JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=x.num ORDER BY x.ord) AS columns,
        CASE WHEN k.contype='f' THEN pn.nspname::text||'.'||pc.relname::text ELSE NULL END AS target,
        ARRAY(SELECT a.attname::text FROM unnest(k.confkey) WITH ORDINALITY AS x(num,ord)
          JOIN pg_attribute a ON a.attrelid=k.confrelid AND a.attnum=x.num ORDER BY x.ord) AS target_columns,
        k.confupdtype::text AS on_update,k.confdeltype::text AS on_delete
      FROM pg_constraint k
      LEFT JOIN pg_class pc ON pc.oid=k.confrelid LEFT JOIN pg_namespace pn ON pn.oid=pc.relnamespace
      WHERE k.conrelid=to_regclass($1) AND k.contype IN ('p','u','f','c')
      ORDER BY k.conname::text
    `,["schoolnest."+table]);
    const pk=constraints.filter(c=>c.kind==="p");
    const uniques=constraints.filter(c=>c.kind==="u").map(c=>c.columns);
    const checks=constraints.filter(c=>c.kind==="c").map(c=>c.name);
    const fks=constraints.filter(c=>c.kind==="f").map(({name,columns,target,target_columns,on_update,on_delete})=>
      ({name,columns,target,target_columns,on_update,on_delete}));
    requireTrue(constraints.every(c=>c.validated===true && c.deferrable===false) &&
      pk.length===1 && same(pk[0].columns,spec.pk) && same(uniques,spec.unique) &&
      same(checks,spec.checks) && same(fks,spec.fks), "Identity constraints invalid: "+table);
  }
  const {rows:[index]}=await client.query(`
    SELECT i.indisvalid AND i.indisready AND i.indislive AND NOT i.indisunique AND
      i.indpred IS NULL AND i.indexprs IS NULL AND i.indnkeyatts=2 AND i.indnatts=2
      AND am.amname='btree' AS usable,
      ARRAY(SELECT a.attname::text FROM unnest(i.indkey) WITH ORDINALITY x(num,ord)
        JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=x.num ORDER BY x.ord) AS columns
    FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_am am ON am.oid=c.relam
    WHERE i.indrelid='schoolnest.school_memberships'::regclass
      AND c.relname='school_memberships_user_school_idx'
  `);
  requireTrue(index?.usable===true && same(index.columns,["user_id","school_id"]), "Membership user-first index invalid.");
}

export async function verifyIdentityMasterRuntimeDenied(client) {
  for (const table of Object.keys(tables)) {
    const {rows:[r]}=await client.query(`
      SELECT NOT EXISTS (SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p(priv)
        WHERE has_table_privilege(current_user,$1,p.priv)) AS table_denied,
      NOT EXISTS (SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p(priv)
        WHERE has_any_column_privilege(current_user,$1,p.priv)) AS column_denied
    `,["schoolnest."+table]);
    requireTrue(r?.table_denied===true && r.column_denied===true,"Identity runtime privilege detected: "+table);
    let actual;
    // Fixed identifier allowlist, safe read-only probe; no row data selected.
    try { await client.query("SELECT 1 FROM schoolnest."+table+" WHERE false"); }
    catch(error) { actual=error?.code; }
    requireTrue(actual==="42501","Identity runtime permission denial not confirmed: "+table);
  }
  for (const type of Object.keys(types)) {
    const {rows:[r]}=await client.query("SELECT NOT has_type_privilege(current_user,$1,'USAGE') AS denied",["schoolnest."+type]);
    requireTrue(r?.denied===true,"Identity runtime type privilege detected: "+type);
  }
}

export async function verifySyntheticIdentityMemberships(client, log=console.log) {
  // Check actual session on the same connection, before BEGIN and all DML.
  const {rows:[r]}=await client.query(`
    SELECT current_database() AS db,current_user AS role,session_user AS session_role,
      current_setting('server_version_num')::int/10000 AS major,rolsuper,rolbypassrls,
      rolcreatedb,rolcreaterole,rolreplication
    FROM pg_roles WHERE rolname=current_user
  `);
  requireTrue(r?.db==="schoolnest_test" && r.role==="schoolnest_test_migrator" &&
    r.session_role===r.role && r.major===19 &&
    [r.rolsuper,r.rolbypassrls,r.rolcreatedb,r.rolcreaterole,r.rolreplication].every(v=>v===false),
    "Synthetic identity fixtures require PostgreSQL 19 test migrator.");
  const userA=randomUUID(),userB=randomUUID(),schoolA=randomUUID(),schoolB=randomUUID();
  const token=randomUUID(),email="test-"+token+"@example.invalid";
  // Synthetic phone-format string; no OTP, calls, provider or delivery invoked.
  const phone="+999"+String(randomInt(1_000_000_000,10_000_000_000));
  const userSql="INSERT INTO schoolnest.users(user_id,display_name) VALUES($1,$2) RETURNING status,version,created_at,updated_at";
  const idSql="INSERT INTO schoolnest.login_identities(user_id,kind,normalized_value) VALUES($1,$2,$3) RETURNING identity_id,verified_at";
  const memSql="INSERT INTO schoolnest.school_memberships(school_id,user_id) VALUES($1,$2) RETURNING status,version";
  async function reject(sql,params,expected,label) {
    await client.query("SAVEPOINT identity_negative");
    let actual;
    try { await client.query(sql,params); }
    catch(error) { actual=error?.code; }
    finally {
      await client.query("ROLLBACK TO SAVEPOINT identity_negative");
      await client.query("RELEASE SAVEPOINT identity_negative");
    }
    requireTrue(actual===expected,"Identity constraint not confirmed: "+label+" (expected "+expected+", actual "+(actual??"NONE")+")");
  }
  await client.query("BEGIN");
  try {
    await client.query("INSERT INTO schoolnest.schools(school_id,school_code,name) VALUES($1,$2,$3),($4,$5,$6)",
      [schoolA,"id-a-"+token,"Synthetic identity A",schoolB,"id-b-"+token,"Synthetic identity B"]);
    const {rows:[a]}=await client.query(userSql,[userA,"Synthetic user A"]);
    await client.query(userSql,[userB,"Synthetic user B"]);
    requireTrue(a?.status==="PENDING" && a.version===1 && a.created_at && a.updated_at &&
      new Date(a.created_at).getTime()===new Date(a.updated_at).getTime(),"Identity user defaults invalid.");
    const {rows:[e]}=await client.query(idSql,[userA,"EMAIL",email]);
    const {rows:[p]}=await client.query(idSql,[userA,"PHONE",phone]);
    requireTrue(e?.identity_id && p?.identity_id && e.identity_id!==p.identity_id &&
      e.verified_at===null && p.verified_at===null,"Identifiers must start unverified.");
    const {rows:[m]}=await client.query(memSql,[schoolA,userA]);
    await client.query(memSql,[schoolB,userA]);
    await client.query(memSql,[schoolA,userB]);
    requireTrue(m?.status==="PENDING" && m.version===1,"Membership defaults invalid.");
    const {rows:memberships}=await client.query("SELECT school_id FROM schoolnest.school_memberships WHERE user_id=$1",[userA]);
    requireTrue(memberships.length===2 && memberships.some(x=>x.school_id===schoolA) &&
      memberships.some(x=>x.school_id===schoolB),"Global identity multi-school relationship invalid.");
    log("PASS: test — global user, unverified email/phone and multi-school membership defaults");

    await reject(userSql,[randomUUID(),"  "],"23514","blank display name");
    await reject("UPDATE schoolnest.users SET version=0 WHERE user_id=$1",[userA],"23514","invalid user version");
    await reject("UPDATE schoolnest.users SET status='UNKNOWN' WHERE user_id=$1",[userA],"22P02","invalid user lifecycle");
    for(const value of ["UPPER@example.invalid","bad email@example.invalid","no-domain","a..b@example.invalid","a.@example.invalid"])
      await reject(idSql,[userB,"EMAIL",value],"23514","noncanonical email");
    for(const value of ["9991234567","+0123456","+91 1234567","+1234567890123456","+1","+12\n"])
      await reject(idSql,[userB,"PHONE",value],"23514","noncanonical phone");
    await reject(idSql,[userB,"EMAIL",email],"23505","duplicate global email");
    await reject(idSql,[userB,"PHONE",phone],"23505","duplicate global phone");
    await reject(idSql,[userA,"EMAIL","other-"+token+"@example.invalid"],"23505","duplicate user identity kind");
    await reject(idSql,[randomUUID(),"EMAIL","orphan-"+token+"@example.invalid"],"23503","orphan login identity");
    await reject("UPDATE schoolnest.login_identities SET verified_at=created_at - interval '1 second' WHERE identity_id=$1",[e.identity_id],"23514","invalid verification timestamp");
    await reject(memSql,[schoolA,userA],"23505","duplicate membership");
    await reject(memSql,[randomUUID(),userA],"23503","orphan school");
    await reject(memSql,[schoolA,randomUUID()],"23503","orphan user");
    await reject("UPDATE schoolnest.school_memberships SET version=0 WHERE school_id=$1 AND user_id=$2",[schoolA,userA],"23514","invalid membership version");
    await reject("UPDATE schoolnest.school_memberships SET status='UNKNOWN' WHERE school_id=$1 AND user_id=$2",[schoolA,userA],"22P02","invalid membership lifecycle");
    await reject("DELETE FROM schoolnest.users WHERE user_id=$1",[userA],"23001","restrict user deletion");
    await reject("DELETE FROM schoolnest.schools WHERE school_id=$1",[schoolA],"23001","restrict school deletion");
    log("PASS: test — identifier normalization, uniqueness, composite membership, FK and lifecycle constraints");

    // Lifecycle storage only; no actual login or session is activated.
    await client.query("UPDATE schoolnest.users SET status='ACTIVE',version=version+1,updated_at=CURRENT_TIMESTAMP WHERE user_id=$1",[userA]);
    await client.query("UPDATE schoolnest.school_memberships SET status='ACTIVE',version=version+1,updated_at=CURRENT_TIMESTAMP WHERE school_id=$1 AND user_id=$2",[schoolA,userA]);
    const {rows:states}=await client.query("SELECT school_id,status,version FROM schoolnest.school_memberships WHERE user_id=$1",[userA]);
    requireTrue(states.some(x=>x.school_id===schoolA && x.status==="ACTIVE" && x.version===2) &&
      states.some(x=>x.school_id===schoolB && x.status==="PENDING" && x.version===1),
      "Membership lifecycle update affected another school.");
  } finally {
    await client.query("ROLLBACK");
  }
  const {rows:[remaining]}=await client.query(`
    SELECT NOT EXISTS(SELECT 1 FROM schoolnest.users WHERE user_id IN ($1,$2))
      AND NOT EXISTS(SELECT 1 FROM schoolnest.login_identities WHERE user_id IN ($1,$2))
      AND NOT EXISTS(SELECT 1 FROM schoolnest.school_memberships WHERE user_id IN ($1,$2) OR school_id IN ($3,$4))
      AND NOT EXISTS(SELECT 1 FROM schoolnest.schools WHERE school_id IN ($3,$4)) AS clean
  `,[userA,userB,schoolA,schoolB]);
  requireTrue(remaining?.clean===true,"Identity fixture rollback not confirmed.");
  log("PASS: test — membership lifecycle independent per school; all synthetic identity fixtures rolled back");
}
