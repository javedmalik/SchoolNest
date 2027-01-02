import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { parseInput } from "../../common/validation/parse-input.ts";
import { AppError } from "../../common/errors/app-error.ts";
import { isCanonicalTenantId } from "../../common/tenancy/tenant-context.ts";

const id=z.string().refine(isCanonicalTenantId);
const version=z.number().int().min(1).max(2147483646);
const offset=z.number().int().min(0).max(100000);
const name=(max:number)=>z.string().trim().min(1).max(max);
const email=z.email().max(254).regex(/^[a-z0-9][a-z0-9.!#$%&'*+/=?^_`{|}~-]*@example\.invalid$/);
const tier=z.enum(["BASIC","STANDARD","PREMIUM"]);
const slab=z.enum(["S1","S2","S3","S4","S5","S6","S7","ENTERPRISE"]);
const cycle=z.enum(["MONTHLY","ANNUAL"]);
const schoolStatus=z.enum(["PENDING","ACTIVE","SUSPENDED","ARCHIVED"]);
const itemKind=z.enum(["BRANCH","YEAR","TERM","CLASS","SECTION","SUBJECT"]);
const feature=z.enum(["students","attendance","academics","fees","communication","transport","ai","workforce","payroll","ai_marking","hostel","white_label","dedicated_support"]);
const roles=z.enum(["TEACHER","RECEPTIONIST","ACCOUNTANT","HR_ADMIN","PARENT","STUDENT","TRANSPORT_MANAGER","LIBRARIAN","HOSTEL_WARDEN"]);
const schema=z.discriminatedUnion("action",[
 z.object({action:z.literal("access")}).strict(),
 z.object({action:z.literal("platform.list"),query:z.string().trim().max(100),status:z.union([schoolStatus,z.literal("")]),offset}).strict(),
 z.object({action:z.literal("platform.create"),code:z.string().min(3).max(48).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),name:name(200),region:z.string().trim().max(100),tier,slab,cycle}).strict(),
 z.object({action:z.literal("platform.details"),schoolId:id}).strict(),
 z.object({action:z.literal("platform.status"),schoolId:id,status:schoolStatus,version}).strict(),
 z.object({action:z.literal("platform.edit"),schoolId:id,name:name(200),region:z.string().trim().max(100),version}).strict(),
 z.object({action:z.literal("platform.subscription"),schoolId:id,tier,slab,cycle,status:z.enum(["TRIAL","ACTIVE","PAUSED","CANCELLED"]),version}).strict(),
 z.object({action:z.literal("platform.price"),tier,slab,monthlyPaise:z.number().int().min(0).max(2147483647).nullable(),version}).strict(),
 z.object({action:z.literal("platform.feature"),schoolId:id,feature,enabled:z.boolean()}).strict(),
 z.object({action:z.literal("platform.invite"),schoolId:id,email}).strict(),
 z.object({action:z.literal("platform.cancel_invite"),schoolId:id,id}).strict(),
 z.object({action:z.literal("platform.admin_member_status"),schoolId:id,id,status:z.enum(["ACTIVE","SUSPENDED"]),version}).strict(),
 z.object({action:z.literal("platform.audit"),offset}).strict(),
 z.object({action:z.literal("platform.admins"),offset}).strict(),
 z.object({action:z.literal("platform.grant"),id,permission:z.enum(["directory.read","directory.write","plans.write","invitations.write","audit.read","administrators.manage"]),enabled:z.boolean()}).strict(),
 z.object({action:z.literal("invitations.mine")}).strict(),
 z.object({action:z.literal("invitations.accept"),id}).strict(),
 z.object({action:z.literal("school.details"),offset,memberOffset:offset}).strict(),
 z.object({action:z.literal("school.profile"),board:z.string().trim().max(80),udise:z.string().trim().max(32),address:z.string().trim().max(400),color:z.string().regex(/^#[0-9A-Fa-f]{6}$/),version:z.union([z.literal(0),version])}).strict(),
 z.object({action:z.literal("school.item"),id:id.nullable(),version:z.union([z.literal(0),version]),kind:itemKind,parentId:id.nullable(),label:name(120),address:z.string().trim().max(400).optional(),startsOn:z.iso.date().nullable(),endsOn:z.iso.date().nullable()}).strict(),
 z.object({action:z.literal("school.archive_item"),id,version}).strict(),
 z.object({action:z.literal("school.invite"),email,role:roles}).strict(),
 z.object({action:z.literal("school.cancel_invite"),id}).strict(),
 z.object({action:z.literal("school.member_status"),id,status:z.enum(["ACTIVE","SUSPENDED"]),version}).strict(),
 z.object({action:z.literal("school.custom_role"),label:name(80)}).strict(),
 z.object({action:z.literal("school.assign_role"),id,roleId:id,enabled:z.boolean()}).strict(),
 z.object({action:z.literal("school.audit"),offset}).strict(),
]);
export function parseAdministration(input:unknown) {
 const x=parseInput(schema,input);
 if(x.action==="school.item") {
  const dates=x.kind==="YEAR"||x.kind==="TERM";
  if((x.kind!=="BRANCH"&&Boolean(x.address)) || (x.id===null)!==(x.version===0) || ((x.kind==="TERM"||x.kind==="SECTION")!==(x.parentId!==null)) ||
     (dates?(!x.startsOn||!x.endsOn||x.startsOn>x.endsOn):(x.startsOn!==null||x.endsOn!==null))) throw new AppError("VALIDATION_ERROR");
 }
 return x;
}
export type AdministrationInput=ReturnType<typeof parseAdministration>;
export type AdministrationActor={user:string;sid:string;school:string|null};
export type Administration= (actor:AdministrationActor,input:AdministrationInput)=>Promise<Record<string,unknown>>;
export function createAdministration(db:Pick<PrismaClient,"$queryRaw">):Administration {
 return async (actor,input)=>{
  if(input.action.startsWith("school.")&&!actor.school) throw new AppError("TENANT_ACCESS_DENIED");
  const {action,...data}=input;
  const [r]=await db.$queryRaw<{result:Record<string,unknown>}[]>`
   SELECT schoolnest.administration_call(${actor.user}::uuid,${actor.sid}::uuid,${actor.school}::uuid,${action},${JSON.stringify(data)}::jsonb) AS result`;
  if(!r?.result || typeof r.result!=="object" || Array.isArray(r.result)) throw new AppError("SERVICE_UNAVAILABLE");
  const e=r.result.error;
  if(e==="DENIED") throw new AppError("TENANT_ACCESS_DENIED");
  if(e==="CONFLICT") throw new AppError("CONFLICT");
  if(e==="NOT_FOUND") throw new AppError("NOT_FOUND");
  if(e==="INVALID") throw new AppError("VALIDATION_ERROR");
  if(e!==undefined) throw new AppError("SERVICE_UNAVAILABLE");
  return r.result;
 };
}
