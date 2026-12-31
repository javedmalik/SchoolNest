// Database-only checkpoint. This module is not an authentication service and
// must never be mounted in the API. No real password or hash is logged.
import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword, verifyPassword } from "../src/modules/authentication/password-hashing.ts";

export class PasswordCredentialFailure extends Error {}
function requireTrue(condition,message) {
  if (!condition) throw new PasswordCredentialFailure(message);
}
const table="schoolnest.password_credentials";
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

export async function verifyPasswordCredentialCatalog(client,expectedOwner) {
  const {rows:[r]}=await client.query(`
    SELECT pg_get_userbyid(c.relowner) AS owner,
      NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) acl
        WHERE acl.grantee<>c.relowner) AS owner_only,
      NOT EXISTS(SELECT 1 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) acl
        WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped AND acl.grantee<>c.relowner) AS columns_owner_only,
      NOT c.relrowsecurity AND NOT c.relforcerowsecurity AS closed_control_plane
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='schoolnest' AND c.relname='password_credentials' AND c.relkind='r'
  `);
  requireTrue(r?.owner===expectedOwner && r.owner_only===true && r.columns_owner_only===true &&
    r.closed_control_plane===true,"Credential table ownership, privilege or access model mismatch.");
  const {rows:columns}=await client.query(`
    SELECT a.attname::text AS name,format_type(a.atttypid,a.atttypmod) AS type,
      a.attnotnull AS required,pg_get_expr(d.adbin,d.adrelid) AS default_value,
      CASE WHEN a.attname='password_hash' THEN col.collname::text ELSE NULL END AS hash_collation
    FROM pg_attribute a
    LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    LEFT JOIN pg_collation col ON col.oid=a.attcollation
    WHERE a.attrelid='schoolnest.password_credentials'::regclass AND a.attnum>0 AND NOT a.attisdropped
    ORDER BY a.attnum
  `);
  const expected=[
    ["user_id","uuid",null,null],
    ["password_hash","text",null,"C"],
    ["password_changed_at","timestamp(3) with time zone","CURRENT_TIMESTAMP",null],
    ["must_change_password","boolean","TRUE",null],
    ["version","integer","1",null],
    ["created_at","timestamp(3) with time zone","CURRENT_TIMESTAMP",null],
    ["updated_at","timestamp(3) with time zone","CURRENT_TIMESTAMP",null],
  ];
  requireTrue(columns.every(c=>c.required===true) && same(columns.map(c=>
    [c.name,c.type,c.default_value===null?null:String(c.default_value).toUpperCase(),c.hash_collation]),expected),
    "Credential column types, required fields, defaults or collation mismatch.");
  const {rows:constraints}=await client.query(`
    SELECT k.conname::text AS name,k.contype::text AS kind,k.convalidated AS validated,
      k.condeferrable AS deferrable,
      ARRAY(SELECT a.attname::text FROM unnest(k.conkey) WITH ORDINALITY x(num,ord)
        JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=x.num ORDER BY x.ord) AS columns,
      CASE WHEN k.contype='f' THEN pn.nspname::text||'.'||pc.relname::text ELSE NULL END AS target,
      ARRAY(SELECT a.attname::text FROM unnest(k.confkey) WITH ORDINALITY x(num,ord)
        JOIN pg_attribute a ON a.attrelid=k.confrelid AND a.attnum=x.num ORDER BY x.ord) AS target_columns,
      k.confupdtype::text AS on_update,k.confdeltype::text AS on_delete
    FROM pg_constraint k
    LEFT JOIN pg_class pc ON pc.oid=k.confrelid LEFT JOIN pg_namespace pn ON pn.oid=pc.relnamespace
    WHERE k.conrelid='schoolnest.password_credentials'::regclass AND k.contype IN ('p','u','f','c')
    ORDER BY k.conname::text
  `);
  const pk=constraints.filter(c=>c.kind==="p"), fks=constraints.filter(c=>c.kind==="f");
  const checks=constraints.filter(c=>c.kind==="c").map(c=>c.name);
  requireTrue(constraints.length===5 && constraints.every(c=>c.validated===true && c.deferrable===false) &&
    pk.length===1 && same(pk[0].columns,["user_id"]) &&
    fks.length===1 && fks[0].name==="password_credentials_user_fk" &&
    same(fks[0].columns,["user_id"]) && fks[0].target==="schoolnest.users" &&
    same(fks[0].target_columns,["user_id"]) && fks[0].on_update==="r" && fks[0].on_delete==="r" &&
    same(checks,["password_credentials_hash_profile","password_credentials_timestamp_order","password_credentials_version_positive"]),
    "Credential primary key, restricted foreign key or check constraints invalid.");
}

export async function verifyPasswordCredentialRuntimeDenied(client) {
  const {rows:[r]}=await client.query(`
    SELECT NOT EXISTS(SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p(priv)
      WHERE has_table_privilege(current_user,$1,p.priv)) AS table_denied,
      NOT EXISTS(SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p(priv)
      WHERE has_any_column_privilege(current_user,$1,p.priv)) AS column_denied
  `,[table]);
  requireTrue(r?.table_denied===true && r.column_denied===true,"Unexpected credential runtime grant.");
  let actual;
  try { await client.query("SELECT password_hash FROM schoolnest.password_credentials WHERE false"); }
  catch(error) { actual=error?.code; }
  requireTrue(actual==="42501","Credential hash read permission denial not confirmed.");
}

// Random canonical PHC-shaped test data, NOT a derived password hash. It is
// never seeded, printed, used for sign-in or returned to an API caller.
// Used for negative constraints only; positive fixtures use the actual service.
function syntheticPhc() {
  const b64=n=>randomBytes(n).toString("base64").replace(/=+$/,"");
  return "$argon2id$v=19$m=65536,t=3,p=1$"+b64(16)+"$"+b64(32);
}
export async function verifySyntheticPasswordCredentials(client,log=console.log) {
  const {rows:[r]}=await client.query(`
    SELECT current_database() AS db,current_user AS role,session_user AS session_role,
      current_setting('server_version_num')::int/10000 AS major,rolsuper,rolbypassrls,
      rolcreatedb,rolcreaterole,rolreplication
    FROM pg_roles WHERE rolname=current_user
  `);
  requireTrue(r?.db==="schoolnest_test" && r.role==="schoolnest_test_migrator" &&
    r.session_role===r.role && r.major===19 &&
    [r.rolsuper,r.rolbypassrls,r.rolcreatedb,r.rolcreaterole,r.rolreplication].every(v=>v===false),
    "Synthetic credentials require PostgreSQL 19 test migrator.");
  // Real service interoperability with current SQL CHECK; these are
  // random synthetic inputs, never a real user's password. Compute before
  // opening the rollback-only transaction. Never print an encoded hash.
  const a=randomUUID(),b=randomUUID();
  const testPassword=randomBytes(32).toString("hex");
  const replacementPassword=randomBytes(32).toString("hex");
  const phc=await hashPassword(testPassword);
  const replacement=await hashPassword(replacementPassword);
  requireTrue(await verifyPassword(testPassword,phc) && await verifyPassword(replacementPassword,replacement),
    "Synthetic Argon2id service verification failed.");
  const insert="INSERT INTO schoolnest.password_credentials(user_id,password_hash) VALUES($1,$2) RETURNING must_change_password,version,password_changed_at,created_at,updated_at,password_hash=$2 AS exact";
  async function reject(sql,params,code,label) {
    await client.query("SAVEPOINT password_negative");
    let actual;
    try { await client.query(sql,params); }
    catch(error){ actual=error?.code; }
    finally {
      await client.query("ROLLBACK TO SAVEPOINT password_negative");
      await client.query("RELEASE SAVEPOINT password_negative");
    }
    requireTrue(actual===code,"Credential constraint not confirmed: "+label+" (expected "+code+", actual "+(actual??"NONE")+")");
  }
  await client.query("BEGIN");
  try {
    await client.query("INSERT INTO schoolnest.users(user_id,display_name) VALUES($1,$2),($3,$4)",
      [a,"Synthetic credential user",b,"Synthetic OTP-only user"]);
    const {rows:[absent]}=await client.query("SELECT NOT EXISTS(SELECT 1 FROM schoolnest.password_credentials WHERE user_id=$1) AS absent",[b]);
    requireTrue(absent?.absent===true,"OTP-only account unexpectedly has a credential.");
    const {rows:[first]}=await client.query(insert,[a,phc]);
    requireTrue(first?.must_change_password===true && first.version===1 && first.exact===true &&
      first.created_at && first.updated_at && first.password_changed_at &&
      new Date(first.created_at).getTime()===new Date(first.updated_at).getTime() &&
      new Date(first.created_at).getTime()===new Date(first.password_changed_at).getTime(),
      "Credential defaults or timestamps invalid.");
    log("PASS: test — optional one-to-one credential, reset-required default and timestamps");
    log("PASS: test — real Argon2id service hash accepted by existing credential constraint (synthetic only)");
    await reject(insert,[a,syntheticPhc()],"23505","duplicate user credential");
    await reject(insert,[randomUUID(),syntheticPhc()],"23503","orphan credential");
    await reject(insert,[b,null],"23502","null credential");
    for(const [value,label] of [
      ["not-a-hash","plaintext-shaped value"],
      [phc.replace("argon2id","argon2i"),"wrong algorithm"],
      [phc.replace("v=19","v=16"),"wrong version"],
      [phc.replace("m=65536","m=19456"),"unapproved memory cost"],
      [phc.replace("t=3","t=1"),"unapproved iteration count"],
      [phc.replace("p=1","p=2"),"unapproved parallelism"],
      [phc.slice(0,-1),"short digest"],
      [phc+"=","padded encoding"],
      [phc+"\n","trailing newline"],
      [phc.slice(0,-1)+"B","noncanonical digest bits"],
      [phc.replace(/([$][A-Za-z0-9+/]{21})[AQgw][$]/,"$1B$"),"noncanonical salt bits"],
    ]) await reject(insert,[b,value],"23514",label);
    await reject("UPDATE schoolnest.password_credentials SET version=0 WHERE user_id=$1",[a],"23514","invalid version");
    await reject("UPDATE schoolnest.password_credentials SET password_changed_at=created_at-interval '1 second' WHERE user_id=$1",[a],"23514","invalid password-change time");
    await reject("UPDATE schoolnest.password_credentials SET updated_at=password_changed_at-interval '1 second' WHERE user_id=$1",[a],"23514","invalid update time");
    await reject("DELETE FROM schoolnest.users WHERE user_id=$1",[a],"23001","restricted account deletion");
    log("PASS: test — approved Argon2id PHC profile, uniqueness, restricted FK and timestamp constraints");
    // The owner simulates replacement with a second real hash of synthetic input.
    // No real password change/reset policy or login is implemented.
    const {rows:[updated]}=await client.query(`
      UPDATE schoolnest.password_credentials SET password_hash=$2,must_change_password=false,
        version=version+1,password_changed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP
      WHERE user_id=$1 AND version=1 RETURNING version,must_change_password,password_hash=$2 AS exact
    `,[a,replacement]);
    requireTrue(updated?.version===2 && updated.must_change_password===false && updated.exact===true,
      "Synthetic versioned credential replacement failed.");
  } finally { await client.query("ROLLBACK"); }
  const {rows:[remaining]}=await client.query(`
    SELECT NOT EXISTS(SELECT 1 FROM schoolnest.password_credentials WHERE user_id IN ($1,$2))
      AND NOT EXISTS(SELECT 1 FROM schoolnest.users WHERE user_id IN ($1,$2)) AS clean
  `,[a,b]);
  requireTrue(remaining?.clean===true,"Synthetic credential rollback not confirmed.");
  log("PASS: test — versioned credential replacement and complete fixture rollback");
}
