import assert from "node:assert/strict";
import { test } from "node:test";
import { Buffer } from "node:buffer";
import { argon2 } from "node:crypto";
import {
  PASSWORD_PROFILE, MAX_PASSWORD_BYTES, MAX_CONCURRENT_PASSWORD_OPERATIONS,
  PasswordHashError, hashPassword, verifyPassword, isApprovedPasswordHash, inspectPasswordHash,
} from "../dist/modules/authentication/password-hashing.js";

// All inputs in this file are public synthetic test fixtures, never credentials.
const sample="phase-01f-2b synthetic passphrase";
const fixture="$argon2id$v=19$m=65536,t=3,p=1$"+"A".repeat(22)+"$"+"A".repeat(43);
function nativeDerive(parameters) {
  return new Promise((resolve,reject)=>argon2("argon2id",parameters,(err,result)=>err?reject(err):resolve(result)));
}
test("native Argon2id passes the public RFC 9106 section 5.3 known-answer vector",async()=>{
  const result=await nativeDerive({
    message:Buffer.alloc(32,1),nonce:Buffer.alloc(16,2),
    secret:Buffer.alloc(8,3),associatedData:Buffer.alloc(12,4),
    memory:32,passes:3,parallelism:4,tagLength:32,
  });
  assert.equal(result.toString("hex"),"0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659");
});
test("approved profile and resource limits are fixed",()=>{
  assert.deepEqual(PASSWORD_PROFILE,{
    algorithm:"argon2id",version:19,memoryKiB:65536,passes:3,parallelism:1,saltBytes:16,digestBytes:32,encodedBytes:97
  });
  assert.ok(Object.isFrozen(PASSWORD_PROFILE));
  assert.equal(MAX_CONCURRENT_PASSWORD_OPERATIONS,2);
  assert.equal(MAX_PASSWORD_BYTES,512);
});
test("hash produces the approved PHC encoding and verifies correct but not incorrect input",async()=>{
  const hash=await hashPassword(sample);
  assert.ok(isApprovedPasswordHash(hash));
  assert.equal(hash.length,97);
  assert.equal(inspectPasswordHash(hash),"CURRENT");
  assert.equal(await verifyPassword(sample,hash),true);
  assert.equal(await verifyPassword(sample+"!",hash),false);
});
test("different random salts and digests for repeated identical input",async()=>{
  const [first,second]=await Promise.all([hashPassword(sample),hashPassword(sample)]);
  const [a,b]=[first,second].map(s=>s.split("$"));
  assert.ok(a[4]!==b[4]);
  assert.ok(a[5]!==b[5]);
  assert.equal(Buffer.from(a[4],"base64").length,16);
  assert.equal(Buffer.from(a[5],"base64").length,32);
  assert.equal(await verifyPassword(sample,second),true);
});
test("PHC verification interoperates with direct native derivation at the approved profile",async()=>{
  const nonce=Buffer.from("000102030405060708090a0b0c0d0e0f","hex");
  const digest=await nativeDerive({
    message:Buffer.from(sample,"utf8"),nonce,memory:65536,passes:3,parallelism:1,tagLength:32,
  });
  const encode=b=>b.toString("base64").replace(/=+$/,"");
  const hash="$argon2id$v=19$m=65536,t=3,p=1$"+encode(nonce)+"$"+encode(digest);
  assert.equal(await verifyPassword(sample,hash),true);
});
test("strict PHC allowlist rejects malformed, noncanonical and unapproved profiles before KDF",async()=>{
  const bad=[
    undefined,null,{}, "",fixture+"\n",fixture+"=",fixture.slice(0,-1),
    fixture.replace("argon2id","argon2i"),fixture.replace("v=19","v=16"),
    fixture.replace("m=65536","m=19456"),fixture.replace("m=65536","m=999999999"),
    fixture.replace("t=3","t=1"),fixture.replace("t=3","t=999999999"),
    fixture.replace("p=1","p=9"),fixture.replace("m=65536","m=065536"),
    fixture.replace("m=65536,t=3,p=1","t=3,m=65536,p=1"),
    fixture.slice(0,-1)+"B",
    fixture.replace(/([$][A-Za-z0-9+/]{21})[AQgw][$]/,"$1B$"),
    "x".repeat(100_000),"$2b$12$synthetic",
  ];
  for(const value of bad) {
    assert.equal(isApprovedPasswordHash(value),false);
    assert.equal(inspectPasswordHash(value),"UNSUPPORTED");
    assert.equal(await verifyPassword(sample,value),false);
  }
});
test("technical input bounds reject empty, nonstring, oversize and malformed Unicode without disclosure",async()=>{
  for(const value of [null,123,{}, "", "a".repeat(513), "😀".repeat(129), "\ud800", "\udc00", "a\ud800b"]) {
    await assert.rejects(hashPassword(value),error=>error instanceof PasswordHashError &&
      error.code==="INVALID_PASSWORD_INPUT" && error.message==="Invalid password input.");
    assert.equal(await verifyPassword(value,fixture),false);
  }
});
test("exact UTF-8 semantics preserve whitespace and Unicode without normalization or truncation",async()=>{
  const value=" 😀 Café  ";
  const hash=await hashPassword(value);
  assert.equal(await verifyPassword(value,hash),true);
  assert.equal(await verifyPassword(value.trim(),hash),false);
  assert.equal(await verifyPassword(value.normalize("NFD"),hash),false);
});
test("maximum byte boundary supports 128 four-byte Unicode characters",async()=>{
  const value="😀".repeat(128);
  const hash=await hashPassword(value);
  assert.equal(await verifyPassword(value,hash),true);
  assert.equal(await verifyPassword(value.slice(0,-2),hash),false);
});
test("shared nonqueueing capacity rejects excess hash and verify work and recovers",async()=>{
  const seed=await hashPassword(sample);
  const first=hashPassword(sample), second=verifyPassword(sample,seed);
  try {
    for(const action of [()=>hashPassword(sample),()=>verifyPassword(sample,seed)])
      await assert.rejects(action(),error=>error instanceof PasswordHashError &&
        error.code==="PASSWORD_HASH_BUSY" && error.message==="Password processing capacity is unavailable.");
    // Malformed data does not consume an expensive work slot.
    assert.equal(await verifyPassword(sample,"bad"),false);
  } finally {
    const [result,match]=await Promise.all([first,second]);
    assert.ok(isApprovedPasswordHash(result));
    assert.equal(match,true);
  }
  assert.equal(await verifyPassword(sample,seed),true);
});
