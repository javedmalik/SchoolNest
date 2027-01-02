import { createAdministration } from "../administration/administration.ts";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.ts";
import { createRedisClient, readRedisConfig } from "@school-nest/queue";
import { createDatabase } from "../../infrastructure/database/database.ts";
import { AppError } from "../../common/errors/app-error.ts";
import { readAuthKeys, digest } from "./auth-crypto.ts";
import { createAuthService, type Delivery } from "./auth-service.ts";
import { createAuthRouter } from "./auth-routes.ts";

const increment = "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end; return n";
export async function createTestAuthRuntime(env:NodeJS.ProcessEnv, delivery:Delivery, enableAdministration=false) {
  const keys=readAuthKeys(env), host=env.SCHOOLNEST_DB_HOST??"localhost", port=Number(env.SCHOOLNEST_DB_PORT??5432);
  const password=env.SCHOOLNEST_AUTH_TEST_DB_PASSWORD;
  if(!["localhost","127.0.0.1","::1"].includes(host)||!Number.isInteger(port)||port<1||port>65535||!password)
    throw new Error("Invalid test auth database configuration.");
  const rc=readRedisConfig({...env,NODE_ENV:"test",SCHOOLNEST_REDIS_PORT:"6382",SCHOOLNEST_REDIS_PASSWORD:env.SCHOOLNEST_REDIS_TEST_PASSWORD});
  const db=new PrismaClient({adapter:new PrismaPg({host,port,database:"schoolnest_test",user:"schoolnest_test_auth",password,
    ssl:false,max:4,connectionTimeoutMillis:2000,statement_timeout:5000,application_name:"school-nest-auth-test"},{schema:"schoolnest"})});
  if(!env.SCHOOLNEST_TEST_APP_PASSWORD) { await db.$disconnect(); throw new Error("Test app password required."); }
  const tenantDb=createDatabase({host,port,database:"schoolnest_test",user:"schoolnest_test_app",password:env.SCHOOLNEST_TEST_APP_PASSWORD});
  const redis=createRedisClient(rc);
  try {
    const [r]=await db.$queryRaw<{ok:boolean}[]>`SELECT current_database()='schoolnest_test' AND current_user='schoolnest_test_auth'
      AND session_user=current_user AND current_setting('server_version_num')::int/10000=19
      AND NOT (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication)
      AND NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE member=pg_roles.oid)
      AND NOT has_database_privilege(current_user,'schoolnest_dev','CONNECT')
      AND NOT has_schema_privilege(current_user,'schoolnest','CREATE')
      AND NOT has_table_privilege(current_user,'schoolnest.password_credentials','SELECT')
      AND NOT has_table_privilege(current_user,'schoolnest.users','SELECT')
      AND NOT has_table_privilege(current_user,'schoolnest.auth_school_roles','INSERT')
      AND NOT has_table_privilege(current_user,'schoolnest.auth_events','SELECT') AS ok FROM pg_roles WHERE rolname=current_user`;
    if(!r?.ok) throw new Error("Auth role verification failed.");
    if(enableAdministration){
      const [a]=await db.$queryRaw<{ok:boolean}[]>`SELECT
        has_function_privilege(current_user,'schoolnest.administration_call(uuid,uuid,uuid,text,jsonb)','EXECUTE')
        AND NOT has_table_privilege(current_user,'schoolnest.school_setup_items','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        AND NOT has_table_privilege(current_user,'schoolnest.platform_grants','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS ok`;
      if(!a?.ok) throw new Error("Administration role verification failed.");
    }
    if(!await tenantDb.check()) throw new Error("Tenant database check failed.");
    const service=await createAuthService(db,keys,delivery);
    const router=createAuthRouter(service,async(route,ip,subject)=>{
      try {
        if(redis.status!=="ready") throw new Error("Redis unavailable.");
        for(const [scope,value,max] of [["ip",ip,(route==="refresh"||route.startsWith("administration"))?120:30],...(subject?[["subject",subject,route==="administration-user"?120:5]]:[])] as [string,string,number][]) {
          const k=rc.prefix+":auth:limit:"+digest(keys.hmac,route+":"+scope,value);
          const n=Number(await redis.eval(increment,1,k,"300"));
          if(!Number.isSafeInteger(n)||n<1) throw new Error("Invalid limit result.");
          if(n>max) throw new AppError("RATE_LIMITED");
        }
      } catch(error) { if(error instanceof AppError) throw error; throw new AppError("SERVICE_UNAVAILABLE"); }
    },tenantDb.client,enableAdministration?createAdministration(db):undefined);
    return {service,router,close:async()=>{redis.disconnect();await Promise.all([db.$disconnect(),tenantDb.close()]);},redis};
  } catch { redis.disconnect();await Promise.all([db.$disconnect(),tenantDb.close()]);throw new Error("Test authentication startup rejected."); }
}
