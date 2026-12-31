const tables=["auth_roles","auth_role_permissions","auth_school_roles","auth_platform_admins","auth_sessions","auth_refresh_tokens","auth_challenges","auth_mfa","auth_recovery_codes","auth_events"];
const functions=["auth_state(uuid)","auth_lookup(text,text)","auth_password(uuid)","auth_replace_password(uuid,integer,text)","auth_memberships(uuid)"];
export async function verifyAuthCatalog(client, appRole, test) {
  for(const table of tables) {
    const {rows:[r]}=await client.query(`SELECT pg_get_userbyid(c.relowner)=current_user AS owned,
      has_table_privilege($1,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS app_allowed,
      EXISTS(SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee=0) AS public_allowed
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='schoolnest' AND c.relname=$2`,[appRole,table]);
    if(!r?.owned||r.app_allowed||r.public_allowed) throw new Error("Auth table ACL failed.");
    if(test){
      const {rows:[acl]}=await client.query(`SELECT has_table_privilege('schoolnest_test_auth',$1,'SELECT') AS rd,
        has_table_privilege('schoolnest_test_auth',$1,'INSERT') AS ins,has_table_privilege('schoolnest_test_auth',$1,'UPDATE') AS upd,
        has_table_privilege('schoolnest_test_auth',$1,'DELETE,TRUNCATE,REFERENCES,TRIGGER') AS forbidden`,["schoolnest."+table]);
      const state=["auth_sessions","auth_refresh_tokens","auth_challenges","auth_mfa","auth_recovery_codes"].includes(table);
      if(acl.rd!==(table!=="auth_events")||acl.ins!==(state||table==="auth_events")||acl.upd!==state||acl.forbidden) throw new Error("Auth runtime ACL failed.");
    }
  }
  for(const f of functions){
    const {rows:[r]}=await client.query(`SELECT p.prosecdef, p.proconfig, pg_get_userbyid(p.proowner)=current_user AS owned,
      has_function_privilege($1,p.oid,'EXECUTE') AS app_allowed,
      EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0) AS public_allowed
      FROM pg_proc p WHERE p.oid=to_regprocedure($2)`,[appRole,"schoolnest."+f]);
    if(!r?.prosecdef||!r.owned||!r.proconfig?.includes("search_path=pg_catalog")||r.app_allowed||r.public_allowed) throw new Error("Auth function ACL failed.");
    if(test){
      const {rows:[a]}=await client.query("SELECT has_function_privilege('schoolnest_test_auth',$1,'EXECUTE') AS allowed",["schoolnest."+f]);
      if(!a.allowed) throw new Error("Auth function grant missing.");
    }
  }
}
