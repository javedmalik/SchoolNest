import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {SignJWT} from "jose";
import {generateSync} from "otplib";
import {readAuthKeys,tokenCodec,seal,unseal,randomCode,randomToken,newFactor,totpStep,passwordPolicy,digest} from "../src/modules/authentication/auth-crypto.ts";
import {createApp} from "../src/app.ts";
import {readConfig} from "../src/config/env.ts";
import {createAuthRouter} from "../src/modules/authentication/auth-routes.ts";
import {AppError} from "../src/common/errors/app-error.ts";

test("auth key configuration is test-only, distinct, and exact length",()=>{
  const key=()=>randomBytes(32).toString("hex");
  const env={NODE_ENV:"test",SCHOOLNEST_AUTH_TEST_JWT_KEY:key(),SCHOOLNEST_AUTH_TEST_HMAC_KEY:key(),SCHOOLNEST_AUTH_TEST_MFA_KEY:key()};
  assert.equal(readAuthKeys(env).jwt.length,32);
  assert.throws(()=>readAuthKeys({...env,NODE_ENV:"development"}));
  assert.throws(()=>readAuthKeys({...env,SCHOOLNEST_AUTH_TEST_MFA_KEY:env.SCHOOLNEST_AUTH_TEST_JWT_KEY}));
});
test("JWT strict issuer, audience, type, algorithm and required scope",async()=>{
  const key=randomBytes(32), codec=tokenCodec(key),user=randomUUID(),sid=randomUUID(),school=randomUUID();
  const tok=await codec.issue(user,sid,school);
  assert.deepEqual(await codec.verify(tok),{user,sid,school});
  assert.equal(await tokenCodec(randomBytes(32)).verify(tok),null);
  const bogus=await new SignJWT({sid,school}).setProtectedHeader({alg:"HS256",typ:"JWT"}).setIssuer("school-nest-test").setAudience("school-nest-api-test").setSubject(user).setIssuedAt().setExpirationTime("5m").sign(key);
  assert.equal(await codec.verify(bogus),null);
  assert.equal(await codec.verify(await codec.issue("not-uuid",sid)),null);
});
test("MFA ciphertext is authenticated to user; TOTP window bounded",()=>{
  const key=randomBytes(32), user=randomUUID(), f=newFactor(user);
  const value=seal(key,user,f.secret);
  assert.equal(unseal(key,user,value),f.secret);
  assert.throws(()=>unseal(key,randomUUID(),value));
  const time=Date.now(), c=generateSync({secret:f.secret,epoch:Math.floor(time/1000)});
  assert.equal(totpStep(f.secret,c,time),Math.floor(time/30000));
  assert.equal(totpStep(f.secret,"broken",time),null);
});
test("OTP and refresh randomness formats, keyed namespaces and password policy",()=>{
  assert.match(randomCode(),/^\d{6}$/);assert.match(randomToken(),/^[\w-]{43}$/);
  const k=randomBytes(32);
  assert.notEqual(digest(k,"a","b"),digest(k,"c","b"));
  assert.equal(passwordPolicy("short"),false);
  assert.equal(passwordPolicy("password1234567890"),false);
  assert.equal(passwordPolicy("long unique synthetic passphrase"),true);
});
test("auth router cannot be mounted outside test",()=>{
  const router=createAuthRouter({},async()=>{});
  assert.throws(()=>createApp({config:readConfig({NODE_ENV:"development"}),testAuthRouter:router}));
  assert.throws(()=>createApp({config:readConfig({NODE_ENV:"test",HOST:"0.0.0.0"}),testAuthRouter:router}));
});
test("strict route validation, no-store, rate limiting before login",async()=>{
  const router=createAuthRouter({login:()=>{throw new Error("must not execute");}},async()=>{throw new AppError("RATE_LIMITED");});
  const app=createApp({config:readConfig({NODE_ENV:"test",API_LOG_LEVEL:"silent"}),testAuthRouter:router});
  const server=app.listen(0,"127.0.0.1");
  await new Promise(resolve=>server.once("listening",resolve));
  try{
    const url="http://127.0.0.1:"+server.address().port+"/api/v1/auth/login";
    const post=body=>fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
    assert.equal((await post({kind:"EMAIL",value:"test@example.invalid",password:"abc",schoolId:randomUUID()})).status,400);
    const r=await post({kind:"EMAIL",value:"test@example.invalid",password:"abc"});
    assert.equal(r.status,429);assert.equal(r.headers.get("cache-control"),"no-store");
  }finally{await new Promise(resolve=>server.close(resolve));}
});
