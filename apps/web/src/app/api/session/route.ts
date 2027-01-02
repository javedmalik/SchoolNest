import { NextRequest, NextResponse } from "next/server.js";

// This route is intentionally a local, synthetic TEST gateway, not a production BFF.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const backend = "http://127.0.0.1:4100/api/v1/auth";
const cookieName = "sn_test_session";
const origins = new Set(["http://127.0.0.1:3000", "http://localhost:3000"]);
const ttl = 30 * 60_000;
type Session = { access: string; refresh: string; expires: number; touched: number; created: number; school: string | null; busy: boolean };
type Pending = { kind: "mfa" | "otp" | "reset"; challengeId: string; proof?: string; expires: number; busy: boolean };
const sessions = new Map<string, Session>();
const pending = new Map<string, Pending>();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const opaque = /^[a-f0-9]{64}$/;
const token = /^[A-Za-z0-9_-]{43}$/;
const jwt = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
function id() { return Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, "0")).join(""); }
class Rejected extends Error { readonly status: number; constructor(status: number) { super("Request unavailable"); this.status=status; } }
function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Rejected(400);
  return value as Record<string, unknown>;
}
function str(v: unknown, max = 512): string { if (typeof v !== "string" || !v.length || v.length > max) throw new Rejected(400); return v; }
function exact(v: Record<string, unknown>, keys: string[]) { if (Object.keys(v).some(k => !keys.includes(k)) || keys.some(k => !(k in v))) throw new Rejected(400); }
function response(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "no-store, private", "Pragma": "no-cache", "X-Content-Type-Options": "nosniff" } });
}
function setCookie(res: NextResponse, value: string, age = 1800) {
  // HTTP loopback only; production requires TLS and Secure. Never a bearer/refresh token.
  res.cookies.set(cookieName, value, { httpOnly: true, sameSite: "strict", secure: false, path: "/api/session", maxAge: age });
  return res;
}
async function upstream(path: string, body?: object, access?: string, school?: string): Promise<unknown> {
  let r: Response;
  try {
    r = await fetch(backend + path, { method: body === undefined ? "GET" : "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
      headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(access ? { Authorization: "Bearer " + access } : {}), ...(school ? { "X-School-Id": school } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  } catch { throw new Rejected(503); }
  if (!r.ok) throw new Rejected([400,401,403,409,429,503].includes(r.status) ? r.status : 503);
  try { const x = asObject(await r.json()); if (x.success !== true) throw new Error(); return x.data; }
  catch { throw new Rejected(503); }
}
function tokens(s: unknown) {
  const x = asObject(s);
  if (typeof x.accessToken !== "string" || !jwt.test(x.accessToken) || typeof x.refreshToken !== "string" || !token.test(x.refreshToken) || x.expiresIn !== 300) throw new Rejected(503);
  return { access: x.accessToken, refresh: x.refreshToken, expires: Date.now() + 280_000 };
}
function prune() {
  const now = Date.now();
  for (const [key,s] of sessions) if (!s.busy && (now-s.touched>ttl || now-s.created>7*24*60*60_000)) sessions.delete(key);
  for (const [key,p] of pending) if (!p.busy && p.expires < now) pending.delete(key);
}
function startSession(data: unknown, old: string) {
  const result = tokens(data);
  sessions.delete(old); pending.delete(old);
  if (sessions.size >= 100) throw new Rejected(503);
  const key = id();
  sessions.set(key, { ...result, created: Date.now(), touched: Date.now(), school:null, busy:false });
  return setCookie(response({ signedIn: true }), key);
}
function startPending(data: unknown, kind: Pending["kind"], old: string) {
  const x = asObject(data);
  const challengeId = str(x.challengeId,36);
  if (!uuid.test(challengeId)) throw new Rejected(503);
  const proof = kind === "mfa" ? str(x.proof,43) : undefined;
  if (kind === "mfa" && (!proof || !token.test(proof))) throw new Rejected(503);
  pending.delete(old);
  if (pending.size >= 100) throw new Rejected(503);
  const key = id();
  pending.set(key,{ kind, challengeId, ...(proof ? {proof}:{}), expires:Date.now()+300_000, busy:false });
  return setCookie(response({ verification:kind }),key,300);
}
async function refresh(s: Session) {
  if (Date.now() < s.expires) return;
  Object.assign(s,tokens(await upstream("/refresh",{refreshToken:s.refresh})));
  if (s.school) await select(s,s.school);
}
async function select(s: Session, school: string) {
  const x = asObject(await upstream("/schools/select",{schoolId:school},s.access));
  if (typeof x.accessToken !== "string" || !jwt.test(x.accessToken) || x.expiresIn !== 300) throw new Rejected(503);
  s.access=x.accessToken; s.school=school; s.expires=Date.now()+280_000;
}
async function context(s: Session) {
  const list = await upstream("/schools",undefined,s.access);
  if (!Array.isArray(list) || list.some(x => !x || typeof x.school_id !== "string" || !uuid.test(x.school_id))) throw new Rejected(503);
  const schools = list.map(x => ({schoolId:x.school_id as string}));
  let permissions: string[] = [];
  if (s.school) {
    if (!schools.some(x => x.schoolId === s.school)) { s.school=null; }
    else {
      const x=asObject(await upstream("/tenant",undefined,s.access,s.school));
      if(x.schoolId!==s.school || !Array.isArray(x.permissions) || !x.permissions.includes("school.read")) throw new Rejected(403);
      permissions=x.permissions.filter((p):p is string => p==="school.read" || p==="school.manage");
    }
  }
  return { signedIn:true, schools, schoolId:s.school, permissions };
}
async function bodyOf(req: NextRequest) {
  const reader=req.body?.getReader(); if(!reader) throw new Rejected(400);
  const decoder=new TextDecoder(); let size=0, text="";
  try { for (;;) { const {done,value}=await reader.read(); if(done) break; size+=value.byteLength; if(size>4096) { await reader.cancel(); throw new Rejected(413); } text+=decoder.decode(value,{stream:true}); } text+=decoder.decode(); return asObject(JSON.parse(text)); }
  catch(e) { throw e instanceof Rejected ? e : new Rejected(400); }
}
export async function POST(req: NextRequest) {
  // Compiled production builds never enable the synthetic gateway.
  if (process.env.NODE_ENV !== "development") return response({error:"Test gateway disabled."},404);
  const origin=req.headers.get("origin"), host=req.headers.get("host");
  if (!origin || !origins.has(origin) || host!==new URL(origin).host || req.headers.get("sec-fetch-site")==="cross-site") return response({error:"Request denied."},403);
  if (req.headers.get("content-type")?.split(";")[0]?.trim()!=="application/json") return response({error:"JSON required."},415);
  const key=req.cookies.get(cookieName)?.value??"";
  if (key && !opaque.test(key)) return setCookie(response({error:"Session expired."},401),"",0);
  prune();
  let locked: Session | Pending | undefined;
  try {
    const b=await bodyOf(req), action=b.action;
    const session=sessions.get(key);
    if (action==="login" || action==="otpRequest" || action==="resetRequest") {
      if (session || pending.get(key)?.busy) throw new Rejected(409);
      if(action==="login") {
        exact(b,["action","kind","value","password"]); const x=await upstream("/login",{kind:str(b.kind,5),value:str(b.value,254),password:str(b.password)});
        if(asObject(x).mfaRequired===true) return startPending(x,"mfa",key);
        return startSession(x,key);
      }
      if(action==="otpRequest") { exact(b,["action","phone"]); return startPending(await upstream("/otp/request",{phone:str(b.phone,16)}),"otp",key); }
      exact(b,["action","kind","value"]); return startPending(await upstream("/password/reset/request",{kind:str(b.kind,5),value:str(b.value,254)}),"reset",key);
    }
    if(action==="verify") {
      const p=pending.get(key); if(!p) throw new Rejected(401);
      if(p.busy) throw new Rejected(409); p.busy=true; locked=p;
      const code=str(b.code,43);
      if(p.kind==="reset") { exact(b,["action","code","password"]); await upstream("/password/reset/confirm",{challengeId:p.challengeId,code,password:str(b.password)}); pending.delete(key); return setCookie(response({changed:true}),"",0); }
      exact(b,["action","code"]);
      const x=p.kind==="mfa" ? await upstream("/mfa/login",{challengeId:p.challengeId,proof:p.proof,code}) : await upstream("/otp/verify",{challengeId:p.challengeId,code});
      return startSession(x,key);
    }
    if(action==="cancel") { exact(b,["action"]); if(session || pending.get(key)?.busy) throw new Rejected(409); pending.delete(key); return setCookie(response({cancelled:true}),"",0); }
    if(!session) throw new Rejected(401);
    if(session.busy) throw new Rejected(409); session.busy=true; locked=session;
    if(action==="logout") {
      exact(b,["action"]); sessions.delete(key);
      try { await refresh(session); await upstream("/logout",{},session.access); return setCookie(response({revoked:true}),"",0); }
      catch { return setCookie(response({error:"Signed out locally; server revocation could not be confirmed."},503),"",0); }
    }
    await refresh(session);
    if(action==="administration") {
      const input=asObject(b.request);
      if(typeof input.action!=="string") throw new Rejected(400);
      if(input.action.startsWith("school.")){
        // A stale browser tab must not submit a mutation under another selected school.
        // The supplied ID is a comparison guard only; identity/scope still come from the session.
        exact(b,["action","request","schoolId"]);
        if(typeof b.schoolId!=="string" || !uuid.test(b.schoolId) || !session.school || b.schoolId!==session.school) throw new Rejected(403);
      } else exact(b,["action","request"]);
      const result=await upstream("/administration",input,session.access);
      session.touched=Date.now(); return setCookie(response(result),key);
    }
    if(action==="select") { exact(b,["action","schoolId"]); const school=str(b.schoolId,36); if(!uuid.test(school)) throw new Rejected(400); await select(session,school); }
    else if(action==="context") exact(b,["action"]);
    else if(action==="clearSchool") { exact(b,["action"]); session.school=null; }
    else throw new Rejected(400);
    const result=await context(session); session.touched=Date.now();
    return setCookie(response(result),key);
  } catch(error) {
    const status=error instanceof Rejected?error.status:503;
    const msg=status===401?"Invalid credentials, verification code or expired session.":status===403?"Access denied.":status===429?"Too many attempts. Try again later.":status===409?"Record changed, conflicts, or another operation is in progress. Refresh and try again.":status===400?"Check the submitted details.":"Service unavailable. Start the isolated test API if needed.";
    // Invalid login/code must not drop a pending challenge, but a revoked session must be cleared.
    if(status===401 && sessions.has(key)) { sessions.delete(key); return setCookie(response({error:msg},status),"",0); }
    return response({error:msg},status);
  } finally { if(locked) locked.busy=false; }
}
