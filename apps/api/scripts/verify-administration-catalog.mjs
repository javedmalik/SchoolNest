import assert from "node:assert/strict";
const tables=["platform_grants","saas_prices","school_subscriptions","school_features","school_admin_profiles","school_setup_items","school_invitations","school_custom_roles","school_custom_assignments","administration_events"];
const rls=new Set(["school_admin_profiles","school_setup_items","school_custom_roles","school_custom_assignments"]);
export async function verifyAdministrationCatalog(owner,appRole,test){
 for(const t of tables){
  const {rows:[a]}=await owner.query(`SELECT c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner)=current_user AS owned,
   has_table_privilege($1,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS app,
   EXISTS(SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE grantee=0) AS public
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='schoolnest' AND c.relname=$2`,[appRole,t]);
  assert.ok(a?.owned&&!a.app&&!a.public);
  assert.equal(a.relrowsecurity,rls.has(t));assert.equal(a.relforcerowsecurity,rls.has(t));
  if(test) assert.equal((await owner.query("SELECT has_table_privilege('schoolnest_test_auth',$1,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS allowed",["schoolnest."+t])).rows[0].allowed,false);
 }
 const {rows:[f]}=await owner.query(`SELECT prosecdef,proconfig,has_function_privilege($1,oid,'EXECUTE') AS app,
 EXISTS(SELECT 1 FROM aclexplode(coalesce(proacl,acldefault('f',proowner))) a WHERE grantee=0) AS public FROM pg_proc WHERE oid=to_regprocedure('schoolnest.administration_call(uuid,uuid,uuid,text,jsonb)')`,[appRole]);
 assert.ok(f?.prosecdef&&f.proconfig.includes("search_path=pg_catalog")&&!f.app&&!f.public);
 if(test) assert.equal((await owner.query("SELECT has_function_privilege('schoolnest_test_auth','schoolnest.administration_call(uuid,uuid,uuid,text,jsonb)','EXECUTE') AS allowed")).rows[0].allowed,true);
 else {
  const {rows:[a]}=await owner.query("SELECT CASE WHEN EXISTS(SELECT 1 FROM pg_roles WHERE rolname='schoolnest_test_auth') THEN has_function_privilege('schoolnest_test_auth','schoolnest.administration_call(uuid,uuid,uuid,text,jsonb)','EXECUTE') ELSE false END AS allowed");
  assert.equal(a.allowed,false);
 }
 console.log("PASS: Phase 02 administration catalog, FORCE RLS, app/PUBLIC direct-access denial and narrow test function grant");
}
