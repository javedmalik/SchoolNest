import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.ts";
import { AppError } from "../../common/errors/app-error.ts";
import { hashPassword, verifyPassword } from "./password-hashing.ts";
import { type AuthKeys, digest, equal, newFactor, passwordPolicy, randomCode, randomToken, seal, tokenCodec, totpStep, unseal } from "./auth-crypto.ts";

type Tx = Prisma.TransactionClient;
type State = { user_id:string; active:boolean; credential_version:number; must_change:boolean; privileged:boolean };
type Lookup = State & { password_hash:string|null };
type Session = { session_id:string; user_id:string; credential_version:number; auth_method:string; mfa_at:Date|null; revoked_at:Date|null; valid:boolean };
type Challenge = { challenge_id:string; user_id:string; purpose:string; digest:string; credential_version:number; valid:boolean };
type Factor = { encrypted_secret:string; confirmed_at:Date|null; last_step:bigint };
type Actor = { user:string; sid:string; school:string|null };
export type Delivery = (message:{ kind:"EMAIL"|"PHONE"; destination:string; purpose:"RESET"|"PHONE_LOGIN"; code:string })=>Promise<void>;
const denied = () => new AppError("AUTHENTICATION_REQUIRED");
async function event(tx:Tx,user:string|null,code:string) {
  await tx.$executeRaw`INSERT INTO schoolnest.auth_events(user_id,event_code) VALUES(${user}::uuid,${code})`;
}
async function state(tx:Tx,user:string) {
  return (await tx.$queryRaw<State[]>`SELECT * FROM schoolnest.auth_state(${user}::uuid)`)[0];
}
async function factor(tx:Tx,user:string) {
  return (await tx.$queryRaw<Factor[]>`SELECT encrypted_secret,confirmed_at,last_step FROM schoolnest.auth_mfa WHERE user_id=${user}::uuid FOR UPDATE`)[0];
}

export async function createAuthService(db:PrismaClient, keys:AuthKeys, deliver:Delivery) {
  const codec=tokenCodec(keys.jwt), dummy=await hashPassword(randomToken());
  const hash=(ns:string,value:string)=>digest(keys.hmac,ns,value);
  const lookup=async(kind:string,value:string)=>(await db.$queryRaw<Lookup[]>`SELECT * FROM schoolnest.auth_lookup(${kind},${value})`)[0];
  async function issue(tx:Tx, st:State, method:"PASSWORD"|"PHONE", mfa:boolean) {
    const sid=randomUUID(), refresh=randomToken();
    await tx.$executeRaw`INSERT INTO schoolnest.auth_sessions(session_id,user_id,credential_version,auth_method,mfa_at,expires_at)
      VALUES(${sid}::uuid,${st.user_id}::uuid,${st.credential_version},${method},CASE WHEN ${mfa} THEN CURRENT_TIMESTAMP ELSE NULL END,CURRENT_TIMESTAMP+interval '7 days')`;
    await tx.$executeRaw`INSERT INTO schoolnest.auth_refresh_tokens(token_hash,session_id) VALUES(${hash("refresh",refresh)},${sid}::uuid)`;
    await event(tx,st.user_id,"LOGIN_OK");
    return { accessToken:await codec.issue(st.user_id,sid),refreshToken:refresh,expiresIn:300 };
  }
  async function challenge(tx:Tx, st:State, purpose:string, proof:string) {
    const id=randomUUID();
    await tx.$executeRaw`INSERT INTO schoolnest.auth_challenges(challenge_id,user_id,purpose,digest,credential_version,expires_at)
      VALUES(${id}::uuid,${st.user_id}::uuid,${purpose},${hash(purpose,id+":"+proof)},${st.credential_version},CURRENT_TIMESTAMP+interval '5 minutes')`;
    return id;
  }
  async function consume(tx:Tx,id:string,purpose:string,proof:string) {
    const [c]=await tx.$queryRaw<Challenge[]>`SELECT *, (consumed_at IS NULL AND attempts<5 AND expires_at>CURRENT_TIMESTAMP) AS valid
      FROM schoolnest.auth_challenges WHERE challenge_id=${id}::uuid AND purpose=${purpose} FOR UPDATE`;
    if(!c?.valid) return null;
    if(!equal(c.digest,hash(purpose,id+":"+proof))) {
      await tx.$executeRaw`UPDATE schoolnest.auth_challenges SET attempts=attempts+1 WHERE challenge_id=${id}::uuid`;
      return null;
    }
    const st=await state(tx,c.user_id);
    if(!st?.active || st.credential_version!==c.credential_version) return null;
    return st;
  }
  const finish=(tx:Tx,id:string)=>tx.$executeRaw`UPDATE schoolnest.auth_challenges SET consumed_at=CURRENT_TIMESTAMP WHERE challenge_id=${id}::uuid`;
  async function checkFactor(tx:Tx,user:string,code:string,allowRecovery:boolean) {
    const f=await factor(tx,user);
    if(!f) return false;
    const step=totpStep(unseal(keys.mfa,user,f.encrypted_secret),code);
    if(step!==null && BigInt(step)>f.last_step) {
      await tx.$executeRaw`UPDATE schoolnest.auth_mfa SET last_step=${BigInt(step)},confirmed_at=coalesce(confirmed_at,CURRENT_TIMESTAMP) WHERE user_id=${user}::uuid`;
      return true;
    }
    if(!allowRecovery || !f.confirmed_at || !/^[A-Za-z0-9_-]{43}$/.test(code)) return false;
    return (await tx.$executeRaw`UPDATE schoolnest.auth_recovery_codes SET used_at=CURRENT_TIMESTAMP WHERE user_id=${user}::uuid
      AND digest=${hash("recovery",user+":"+code)} AND used_at IS NULL`)===1;
  }
  async function lockSession(tx:Tx,sid:string) {
    return (await tx.$queryRaw<Session[]>`SELECT *, (revoked_at IS NULL AND expires_at>CURRENT_TIMESTAMP
      AND last_seen_at>CURRENT_TIMESTAMP-interval '30 minutes') AS valid FROM schoolnest.auth_sessions WHERE session_id=${sid}::uuid FOR UPDATE`)[0];
  }
  async function validSession(tx:Tx,s:Session|undefined,user?:string) {
    if(!s?.valid || (user && user!==s.user_id)) return false;
    const st=await state(tx,s.user_id), f=await factor(tx,s.user_id);
    return Boolean(st?.active && !st.must_change && st.credential_version===s.credential_version &&
      (!(st.privileged || f?.confirmed_at) || (s.auth_method==="PASSWORD" && s.mfa_at)));
  }
  async function authenticate(token:string):Promise<Actor|null> {
    const a=await codec.verify(token); if(!a) return null;
    return db.$transaction(async tx=>{
      const s=await lockSession(tx,a.sid);
      if(!await validSession(tx,s,a.user)) return null;
      await tx.$executeRaw`UPDATE schoolnest.auth_sessions SET last_seen_at=GREATEST(last_seen_at,CURRENT_TIMESTAMP) WHERE session_id=${a.sid}::uuid`;
      return a;
    });
  }
  async function membership(user:string,school:string) {
    const rows=await db.$queryRaw<{permission_code:string}[]>`SELECT DISTINCT rp.permission_code FROM schoolnest.auth_memberships(${user}::uuid) m
      JOIN schoolnest.auth_school_roles ar ON ar.school_id=m.school_id AND ar.user_id=${user}::uuid
      JOIN schoolnest.auth_role_permissions rp USING(role_code) WHERE m.school_id=${school}::uuid`;
    return rows.map(r=>r.permission_code);
  }
  return {
    authenticate,membership,
    async platformAdmin(a:Actor) {
      const [r]=await db.$queryRaw<{allowed:boolean}[]>`SELECT EXISTS(SELECT 1 FROM schoolnest.auth_platform_admins WHERE user_id=${a.user}::uuid) AS allowed`;
      return r?.allowed===true;
    },
    async login(kind:"EMAIL"|"PHONE",value:string,password:string) {
      const row=await lookup(kind,value);
      const ok=await verifyPassword(password,row?.password_hash??dummy);
      if(!ok || !row?.active || row.must_change) { await event(db,row?.user_id??null,"LOGIN_DENIED"); throw denied(); }
      const result=await db.$transaction(async tx=>{
        const st=await state(tx,row.user_id);
        if(!st?.active || st.must_change || st.credential_version!==row.credential_version) return null;
        const f=await factor(tx,st.user_id);
        if(st.privileged || f?.confirmed_at) {
          if(!f) return null;
          const proof=randomToken(); return { mfaRequired:true,challengeId:await challenge(tx,st,"MFA_LOGIN",proof),proof };
        }
        return issue(tx,st,"PASSWORD",false);
      });
      if(!result) throw denied(); return result;
    },
    async mfaLogin(id:string,proof:string,code:string) {
      const result=await db.$transaction(async tx=>{
        const st=await consume(tx,id,"MFA_LOGIN",proof);
        if(!st || st.must_change) return null;
        if(!await checkFactor(tx,st.user_id,code,true)) {
          await tx.$executeRaw`UPDATE schoolnest.auth_challenges SET attempts=attempts+1 WHERE challenge_id=${id}::uuid`;
          await event(tx,st.user_id,"MFA_DENIED"); return null;
        }
        await finish(tx,id); return issue(tx,st,"PASSWORD",true);
      });
      if(!result) throw denied(); return result;
    },
    async requestCode(kind:"EMAIL"|"PHONE",value:string,purpose:"RESET"|"PHONE_LOGIN") {
      const row=await lookup(kind,value), code=randomCode();
      if(!row?.active || (purpose==="PHONE_LOGIN" && (row.privileged || row.must_change))) {
        await event(db,null,purpose==="RESET"?"RESET_REQUEST":"OTP_REQUEST"); return { challengeId:randomUUID() };
      }
      const id=await db.$transaction(async tx=>{
        await event(tx,row.user_id,purpose==="RESET"?"RESET_REQUEST":"OTP_REQUEST");
        return challenge(tx,row,purpose,code);
      });
      // External provider must be async/durable before production; test sink only.
      try { await deliver({kind,destination:value,purpose,code}); } catch { /* generic response, no provider leakage */ }
      return {challengeId:id};
    },
    async phoneLogin(id:string,code:string) {
      const result=await db.$transaction(async tx=>{
        const st=await consume(tx,id,"PHONE_LOGIN",code);
        if(!st || st.privileged || st.must_change || (await factor(tx,st.user_id))?.confirmed_at) return null;
        await finish(tx,id); return issue(tx,st,"PHONE",false);
      });
      if(!result) throw denied(); return result;
    },
    async reset(id:string,code:string,password:string) {
      if(!passwordPolicy(password)) throw new AppError("VALIDATION_ERROR");
      // Keep expensive KDF outside DB transaction; route rate limit precedes this.
      const phc=await hashPassword(password);
      const result=await db.$transaction(async tx=>{
        const st=await consume(tx,id,"RESET",code); if(!st) return false;
        const [r]=await tx.$queryRaw<{ok:boolean}[]>`SELECT schoolnest.auth_replace_password(${st.user_id}::uuid,${st.credential_version},${phc}) AS ok`;
        if(!r?.ok) return false;
        await finish(tx,id);
        await tx.$executeRaw`UPDATE schoolnest.auth_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=${st.user_id}::uuid AND revoked_at IS NULL`;
        await event(tx,st.user_id,"PASSWORD_CHANGED"); return true;
      });
      if(!result) throw denied();
    },
    async change(a:Actor,current:string,password:string) {
      if(!passwordPolicy(password)) throw new AppError("VALIDATION_ERROR");
      const st=await state(db,a.user), [p]=await db.$queryRaw<{password_hash:string}[]>`SELECT * FROM schoolnest.auth_password(${a.user}::uuid)`;
      if(!st || !await verifyPassword(current,p?.password_hash??dummy)) throw denied();
      const phc=await hashPassword(password);
      const ok=await db.$transaction(async tx=>{
        const s=await lockSession(tx,a.sid);
        if(!await validSession(tx,s,a.user) || s!.credential_version!==st.credential_version) return false;
        const [r]=await tx.$queryRaw<{ok:boolean}[]>`SELECT schoolnest.auth_replace_password(${a.user}::uuid,${st.credential_version},${phc}) AS ok`;
        if(!r?.ok) return false;
        await tx.$executeRaw`UPDATE schoolnest.auth_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=${a.user}::uuid AND revoked_at IS NULL`;
        await event(tx,a.user,"PASSWORD_CHANGED"); return true;
      });
      if(!ok) throw denied();
    },
    async refresh(token:string) {
      const h=hash("refresh",token);
      const result=await db.$transaction(async tx=>{
        const [ref]=await tx.$queryRaw<{session_id:string}[]>`SELECT session_id FROM schoolnest.auth_refresh_tokens WHERE token_hash=${h}`;
        if(!ref) return null;
        const s=await lockSession(tx,ref.session_id);
        const [r]=await tx.$queryRaw<{used_at:Date|null}[]>`SELECT used_at FROM schoolnest.auth_refresh_tokens WHERE token_hash=${h} FOR UPDATE`;
        if(r?.used_at) {
          await tx.$executeRaw`UPDATE schoolnest.auth_sessions SET revoked_at=coalesce(revoked_at,CURRENT_TIMESTAMP) WHERE session_id=${ref.session_id}::uuid`;
          await event(tx,s?.user_id??null,"REFRESH_REUSE"); return null;
        }
        if(!await validSession(tx,s)) return null;
        const next=randomToken();
        await tx.$executeRaw`UPDATE schoolnest.auth_refresh_tokens SET used_at=CURRENT_TIMESTAMP WHERE token_hash=${h}`;
        await tx.$executeRaw`INSERT INTO schoolnest.auth_refresh_tokens(token_hash,session_id) VALUES(${hash("refresh",next)},${ref.session_id}::uuid)`;
        await tx.$executeRaw`UPDATE schoolnest.auth_sessions SET last_seen_at=GREATEST(last_seen_at,CURRENT_TIMESTAMP) WHERE session_id=${ref.session_id}::uuid`;
        await event(tx,s!.user_id,"REFRESH_OK");
        return {accessToken:await codec.issue(s!.user_id,s!.session_id),refreshToken:next,expiresIn:300};
      });
      if(!result) throw denied(); return result;
    },
    async logout(a:Actor) {
      await db.$transaction(async tx=>{
        await tx.$executeRaw`UPDATE schoolnest.auth_sessions SET revoked_at=coalesce(revoked_at,CURRENT_TIMESTAMP) WHERE session_id=${a.sid}::uuid AND user_id=${a.user}::uuid`;
        await event(tx,a.user,"LOGOUT");
      });
    },
    async memberships(a:Actor) {
      return db.$queryRaw<{school_id:string}[]>`SELECT * FROM schoolnest.auth_memberships(${a.user}::uuid)`;
    },
    async selectSchool(a:Actor,school:string) {
      const permissions=await membership(a.user,school);
      if(!permissions.includes("school.read")) throw new AppError("TENANT_ACCESS_DENIED");
      await event(db,a.user,"SCHOOL_SELECTED");
      return {accessToken:await codec.issue(a.user,a.sid,school),permissions,expiresIn:300};
    },
    async enroll(a:Actor,password:string) {
      const [p]=await db.$queryRaw<{password_hash:string}[]>`SELECT * FROM schoolnest.auth_password(${a.user}::uuid)`;
      if(!await verifyPassword(password,p?.password_hash??dummy)) throw denied();
      const result=await db.$transaction(async tx=>{
        const s=await lockSession(tx,a.sid);
        if(!await validSession(tx,s,a.user) || s?.auth_method!=="PASSWORD" || await factor(tx,a.user)) return null;
        const f=newFactor(a.user);
        const n=await tx.$executeRaw`INSERT INTO schoolnest.auth_mfa(user_id,encrypted_secret) VALUES(${a.user}::uuid,${seal(keys.mfa,a.user,f.secret)}) ON CONFLICT DO NOTHING`;
        return n===1?{uri:f.uri}:null;
      });
      if(!result) throw denied(); return result;
    },
    async confirmFactor(a:Actor,code:string) {
      const result=await db.$transaction(async tx=>{
        const s=await lockSession(tx,a.sid);
        if(!await validSession(tx,s,a.user) || s?.auth_method!=="PASSWORD") return null;
        const f=await factor(tx,a.user);
        if(!f || f.confirmed_at || !await checkFactor(tx,a.user,code,false)) return null;
        const codes=Array.from({length:8},randomToken);
        for(const c of codes) await tx.$executeRaw`INSERT INTO schoolnest.auth_recovery_codes(user_id,digest) VALUES(${a.user}::uuid,${hash("recovery",a.user+":"+c)})`;
        await tx.$executeRaw`UPDATE schoolnest.auth_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=${a.user}::uuid AND revoked_at IS NULL`;
        await event(tx,a.user,"MFA_ENROLLED"); return { recoveryCodes:codes };
      });
      if(!result) throw denied(); return result;
    },
  };
}
export type AuthService = Awaited<ReturnType<typeof createAuthService>>;
