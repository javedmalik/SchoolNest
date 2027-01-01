export type SchoolContext = {signedIn:true; schools:{schoolId:string}[]; schoolId:string|null; permissions:string[]};
export class SessionError extends Error { readonly status:number; constructor(status:number,message:string){super(message);this.status=status;} }
export async function sessionRequest(body:Record<string,unknown>,signal?:AbortSignal) {
  let r=await fetch("/api/session",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),...(signal?{signal}:{})});
  if(r.status===409 && body.action==="context" && !signal?.aborted){
    await new Promise(resolve=>setTimeout(resolve,350));
    r=await fetch("/api/session",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),...(signal?{signal}:{})});
  }
  const data=await r.json();
  if(!r.ok) throw new SessionError(r.status,typeof data.error==="string"?data.error:"Request failed.");
  return data as Record<string,unknown>;
}
export function readContext(data:Record<string,unknown>):SchoolContext {
  if(data.signedIn!==true||!Array.isArray(data.schools)||data.schools.some(x=>!x||typeof x.schoolId!=="string")||(data.schoolId!==null&&typeof data.schoolId!=="string")||!Array.isArray(data.permissions)||data.permissions.some(p=>typeof p!=="string")) throw new Error("Invalid school context.");
  return {signedIn:true,schools:data.schools,schoolId:data.schoolId,permissions:data.permissions};
}
export function canManage(context:SchoolContext) { return Boolean(context.schoolId && context.permissions.includes("school.read") && context.permissions.includes("school.manage")); }
