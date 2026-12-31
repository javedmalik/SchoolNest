// Local verification only. No request handler or authority adapter from this
// file is installed in createApp or server.ts.
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.ts";
import { createTenantBoundary } from "../src/common/tenancy/tenant-context.ts";
import { createTenantTransactionRunner } from "../src/infrastructure/database/tenant-transaction.ts";
import { AppError } from "../src/common/errors/app-error.ts";

export class PrismaTenantFailure extends Error {}
function requireTrue(condition, message) {
  if (!condition) throw new PrismaTenantFailure(message);
}

export async function verifyPrismaTenantContext(connection, log = console.log) {
  requireTrue(connection.database === "schoolnest_test" && connection.user === "schoolnest_test_app" &&
    ["localhost","127.0.0.1","::1"].includes(connection.host), "Prisma tenant fixtures require local test app credentials.");
  // Dedicated one-connection pool tests actual reuse without altering the API's
  // existing bounded five-connection pool. No migration credentials here.
  const adapter = new PrismaPg({
    ...connection, ssl:false, max:1, idleTimeoutMillis:30_000,
    connectionTimeoutMillis:2_000, statement_timeout:2_000, query_timeout:3_000,
    application_name:"schoolnest-tenant-verifier"
  }, {schema:"schoolnest"});
  const client = new PrismaClient({adapter});
  const actorA=randomUUID(), actorB=randomUUID(), schoolA=randomUUID(), schoolB=randomUUID(), probe=randomUUID(), item=randomUUID();
  const identities=new WeakMap();
  const boundary=createTenantBoundary({
    authenticate: async request => identities.get(request) ?? null,
    resolveMembership: async (actorId,schoolId) => {
      if ((actorId===actorA && schoolId===schoolA) || (actorId===actorB && schoolId===schoolB))
        return {actorId,schoolId,membershipActive:true,schoolActive:true};
      return null;
    }
  });
  const run=createTenantTransactionRunner(boundary,client);
  const responses=[];
  async function authorize(actorId,schoolId) {
    // No HTTP listener: isolated synthetic request state; real HTTP middleware
    // is covered by the automated Express tests.
    const req={rawHeaders:["X-School-Id",schoolId],aborted:false};
    const res=new EventEmitter();
    responses.push(res);
    if(actorId) identities.set(req,{actorId});
    await new Promise((resolve,reject)=>boundary.middleware(req,res,error=>error?reject(error):resolve()));
    return req;
  }
  async function expectAuthDenied(actorId,schoolId,code) {
    let caught;
    try { await authorize(actorId,schoolId); } catch(error) { caught=error; }
    requireTrue(caught instanceof AppError && caught.code===code,"Synthetic authorization denial not confirmed.");
  }
  let pid;
  async function cleanConnection() {
    const [row]=await client.$queryRaw`
      SELECT pg_backend_pid()::int AS pid,current_setting('schoolnest.school_id',true) AS scope
    `;
    requireTrue(row && Number.isInteger(row.pid) && (row.scope===null || row.scope===""),
      "Prisma pool returned a connection with tenant context.");
    if(pid===undefined) pid=row.pid;
    requireTrue(pid===row.pid,"Single-connection reuse not confirmed; retry after investigating connection failure.");
  }
  const rollback = new Error("ROLLBACK_SYNTHETIC_TENANT_PROBE");
  try {
    await cleanConnection();
    await expectAuthDenied(null,schoolA,"AUTHENTICATION_REQUIRED");
    await expectAuthDenied(actorA,schoolB,"TENANT_ACCESS_DENIED");
    log("PASS: test — synthetic authority rejects unauthenticated and foreign-school requests");
    const reqA=await authorize(actorA,schoolA);
    const reqB=await authorize(actorB,schoolB);
    let caught;
    try {
      await run(reqA,async (data,scope)=>{
        requireTrue(scope.schoolId===schoolA && scope.actorId===actorA && Object.isFrozen(scope) &&
          !("$queryRaw" in data) && !("school" in data),"Unexpected request scope or data facade.");
        await data.tenantRlsProbe.create({data:{schoolId:schoolA,probeId:probe,marker:1}});
        await data.tenantRlsProbeItem.create({data:{schoolId:schoolA,itemId:item,probeId:probe,marker:2}});
        const parents=await data.tenantRlsProbe.findMany({where:{probeId:probe},select:{schoolId:true,marker:true}});
        const children=await data.tenantRlsProbeItem.findMany({where:{itemId:item},select:{schoolId:true,marker:true}});
        requireTrue(parents.length===1 && parents[0].schoolId===schoolA && parents[0].marker===1 &&
          children.length===1 && children[0].schoolId===schoolA && children[0].marker===2,"Prisma scoped fixture query failed.");
        // A deliberate exception forces rollback; no fixture path commits.
        throw rollback;
      });
    } catch(error) { caught=error; }
    requireTrue(caught===rollback,"Prisma fixture did not reach its intended rollback.");
    await cleanConnection();
    log("PASS: test — Prisma transaction-local scope and typed parent/child operations; fixture rolled back");
    const b=await run(reqB,async (data,scope)=>{
      requireTrue(scope.schoolId===schoolB,"Second request received wrong scope.");
      return data.tenantRlsProbe.count({where:{probeId:probe}});
    });
    requireTrue(b===0,"Second tenant saw synthetic parent.");
    await cleanConnection();
    const absent=await run(reqA,async data=>({
      parents:await data.tenantRlsProbe.count({where:{probeId:probe}}),
      children:await data.tenantRlsProbeItem.count({where:{itemId:item}})
    }));
    requireTrue(absent.parents===0 && absent.children===0,"Prisma rollback not confirmed within original tenant scope.");
    await cleanConnection();
    log("PASS: test — same PostgreSQL backend reused across tenants; no context leakage after rollback/read-only commit");
  } finally {
    for(const response of responses) response.emit("finish");
    await client.$disconnect();
  }
}
