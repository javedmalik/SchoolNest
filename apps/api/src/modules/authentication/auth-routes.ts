import { parseAdministration, type Administration } from "../administration/administration.ts";
import { Router, type Request } from "express";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { createTenantTransactionRunner } from "../../infrastructure/database/tenant-transaction.ts";
import type { AuthService } from "./auth-service.ts";
import { AppError } from "../../common/errors/app-error.ts";
import { parseInput } from "../../common/validation/parse-input.ts";
import { sendSuccess } from "../../common/responses/api-response.ts";
import { createTenantBoundary, isCanonicalTenantId } from "../../common/tenancy/tenant-context.ts";
import { PasswordHashError } from "./password-hashing.ts";

const uuid=z.string().refine(isCanonicalTenantId);
const token=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const password=z.string().min(1).max(512);
const code=z.string().regex(/^\d{6}$/);
const kind=z.enum(["EMAIL","PHONE"]);
const identity=z.object({kind,value:z.string().max(254)}).strict().superRefine((x,ctx)=>{
  if(x.kind==="PHONE"?!/^\+[1-9]\d{1,14}$/.test(x.value):!(/^[a-z0-9][a-z0-9.!#$%&'*+/=?^_`{|}~-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(x.value)&&!x.value.includes("..")&&!x.value.includes(".@")))
    ctx.addIssue({code:"custom",message:"Invalid identity"});
});
const login=identity.safeExtend({password});
const otp=z.object({challengeId:uuid,code}).strict();
const reset=otp.extend({password}).strict();
const empty=z.object({}).strict();
export type Limit=(route:string,ip:string,subject?:string)=>Promise<void>;
function bearer(req:Request) {
  const headers=req.rawHeaders.filter((_,i)=>i%2===0).filter(h=>h.toLowerCase()==="authorization");
  const value=req.get("authorization");
  if(headers.length!==1 || !value || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value) || value.length>2048) return null;
  return value.slice(7);
}
export function createAuthRouter(auth:AuthService, limit:Limit, tenantDatabase?:Pick<PrismaClient,"$transaction">, administration?:Administration) {
  const router=Router({caseSensitive:true,strict:true});
  router.use((req,res,next)=>{
    res.set("Cache-Control","no-store");
    if(Object.keys(req.query).length) return next(new AppError("VALIDATION_ERROR"));
    next();
  });
  const actor=async(req:Request)=>{
    const t=bearer(req), a=t?await auth.authenticate(t):null;
    if(!a) throw new AppError("AUTHENTICATION_REQUIRED"); return a;
  };
  const ip=(req:Request)=>req.ip??"unknown";
  router.post("/login",async(req,res)=>{
    const x=parseInput(login,req.body); await limit("login",ip(req),x.kind+":"+x.value);
    return sendSuccess(res,await auth.login(x.kind,x.value,x.password));
  });
  router.post("/mfa/login",async(req,res)=>{
    const x=parseInput(z.object({challengeId:uuid,proof:token,code:z.union([code,token])}).strict(),req.body);
    await limit("mfa-login",ip(req),x.challengeId); return sendSuccess(res,await auth.mfaLogin(x.challengeId,x.proof,x.code));
  });
  router.post("/otp/request",async(req,res)=>{
    const x=parseInput(z.object({phone:z.string().regex(/^\+[1-9]\d{1,14}$/)}).strict(),req.body);
    await limit("otp-request",ip(req),x.phone); return sendSuccess(res,await auth.requestCode("PHONE",x.phone,"PHONE_LOGIN"),202);
  });
  router.post("/otp/verify",async(req,res)=>{
    const x=parseInput(otp,req.body); await limit("otp-verify",ip(req),x.challengeId);
    return sendSuccess(res,await auth.phoneLogin(x.challengeId,x.code));
  });
  router.post("/password/reset/request",async(req,res)=>{
    const x=parseInput(identity,req.body); await limit("reset-request",ip(req),x.kind+":"+x.value);
    return sendSuccess(res,await auth.requestCode(x.kind,x.value,"RESET"),202);
  });
  router.post("/password/reset/confirm",async(req,res)=>{
    const x=parseInput(reset,req.body); await limit("reset-confirm",ip(req),x.challengeId);
    await auth.reset(x.challengeId,x.code,x.password); return sendSuccess(res,{changed:true});
  });
  router.post("/refresh",async(req,res)=>{
    const x=parseInput(z.object({refreshToken:token}).strict(),req.body);
    await limit("refresh",ip(req),x.refreshToken); return sendSuccess(res,await auth.refresh(x.refreshToken));
  });
  router.post("/logout",async(req,res)=>{
    parseInput(empty,req.body??{}); await limit("logout",ip(req)); await auth.logout(await actor(req));
    return sendSuccess(res,{revoked:true});
  });
  router.post("/password/change",async(req,res)=>{
    const x=parseInput(z.object({currentPassword:password,newPassword:password}).strict(),req.body);
    await limit("change",ip(req)); const a=await actor(req); await limit("change-user",ip(req),a.user);
    await auth.change(a,x.currentPassword,x.newPassword); return sendSuccess(res,{changed:true});
  });
  router.post("/mfa/enroll",async(req,res)=>{
    const x=parseInput(z.object({password}).strict(),req.body); await limit("enroll",ip(req));
    const a=await actor(req); await limit("enroll-user",ip(req),a.user);
    return sendSuccess(res,await auth.enroll(a,x.password));
  });
  router.post("/mfa/confirm",async(req,res)=>{
    const x=parseInput(z.object({code}).strict(),req.body); await limit("confirm",ip(req));
    const a=await actor(req); await limit("confirm-user",ip(req),a.user);
    return sendSuccess(res,await auth.confirmFactor(a,x.code));
  });
  router.get("/schools",async(req,res)=>{ await limit("schools",ip(req)); return sendSuccess(res,await auth.memberships(await actor(req))); });
  router.post("/schools/select",async(req,res)=>{
    const x=parseInput(z.object({schoolId:uuid}).strict(),req.body); await limit("select",ip(req));
    return sendSuccess(res,await auth.selectSchool(await actor(req),x.schoolId));
  });
  const boundary=createTenantBoundary({
    async authenticate(req) {
      const t=bearer(req),a=t?await auth.authenticate(t):null;
      return a && a.school && a.school===req.get("x-school-id") ? {actorId:a.user}:null;
    },
    async resolveMembership(user,school) {
      return (await auth.membership(user,school)).includes("school.read") ? {actorId:user,schoolId:school,membershipActive:true,schoolActive:true}:null;
    }
  });
  const withTenant=tenantDatabase ? createTenantTransactionRunner(boundary,tenantDatabase) : undefined;
  router.get("/tenant",async(req,_res,next)=>{await limit("tenant",ip(req));next();},boundary.middleware,async(req,res)=>{
    const scope=boundary.requireScope(req);
    const permissions=await auth.membership(scope.actorId,scope.schoolId);
    if(!permissions.includes("school.read")) throw new AppError("TENANT_ACCESS_DENIED");
    const probeCount=withTenant ? await withTenant(req,data=>data.tenantRlsProbe.count()) : undefined;
    return sendSuccess(res,{schoolId:scope.schoolId,permissions,...(probeCount===undefined?{}:{probeCount})});
  });
  router.get("/tenant/manage-check",async(req,_res,next)=>{await limit("manage-check",ip(req));next();},boundary.middleware,async(req,res)=>{
    const scope=boundary.requireScope(req);
    if(!(await auth.membership(scope.actorId,scope.schoolId)).includes("school.manage")) throw new AppError("TENANT_ACCESS_DENIED");
    return sendSuccess(res,{allowed:true});
  });
  router.get("/platform/check",async(req,res)=>{
    await limit("platform-check",ip(req));
    if(!await auth.platformAdmin(await actor(req))) throw new AppError("TENANT_ACCESS_DENIED");
    return sendSuccess(res,{allowed:true});
  });
  if(administration) router.post("/administration",async(req,res)=>{
    await limit("administration",ip(req));
    const a=await actor(req), input=parseAdministration(req.body);
    // School comes exclusively from the verified JWT. Explicit target IDs
    // are accepted only for platform operations with separate grants.
    await limit("administration-user",ip(req),a.user);
    return sendSuccess(res,await administration(a,input));
  });
  router.use((err:unknown,_req:Request,_res:unknown,next:(e:unknown)=>void)=>{
    next(err instanceof PasswordHashError ? new AppError("SERVICE_UNAVAILABLE"):err);
  });
  return router;
}
