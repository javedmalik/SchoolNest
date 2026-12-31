// Phase 01F-2B: cryptographic primitive only. No database, Redis, HTTP route,
// session, account policy or membership side effects. Never log arguments.
import { argon2, randomBytes, timingSafeEqual } from "node:crypto";

export const PASSWORD_PROFILE = Object.freeze({
  algorithm: "argon2id", version: 19, memoryKiB: 65536, passes: 3,
  parallelism: 1, saltBytes: 16, digestBytes: 32, encodedBytes: 97,
} as const);
export const MAX_PASSWORD_BYTES = 512 as const;
export const MAX_CONCURRENT_PASSWORD_OPERATIONS = 2 as const;

export type PasswordHashErrorCode = "INVALID_PASSWORD_INPUT" | "PASSWORD_HASH_BUSY" | "PASSWORD_HASH_UNAVAILABLE";
const messages: Readonly<Record<PasswordHashErrorCode, string>> = Object.freeze({
  INVALID_PASSWORD_INPUT: "Invalid password input.",
  PASSWORD_HASH_BUSY: "Password processing capacity is unavailable.",
  PASSWORD_HASH_UNAVAILABLE: "Password processing is unavailable.",
});
export class PasswordHashError extends Error {
  readonly code: PasswordHashErrorCode;
  constructor(code: PasswordHashErrorCode) {
    super(messages[code]);
    this.name = "PasswordHashError";
    this.code = code;
  }
}

// Exact canonical PHC profile matches the already-applied 01F-2A CHECK.
// No parsed resource parameters are ever passed to the KDF. A future profile
// requires a reviewed allowlist + additive database migration, not fallback.
const prefix = "$argon2id$v=19$m=65536,t=3,p=1$";
const phcPattern = /^\$argon2id\$v=19\$m=65536,t=3,p=1\$[A-Za-z0-9+/]{21}[AQgw]\$[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]$/;
export function isApprovedPasswordHash(value: unknown): value is string {
  return typeof value === "string" && value.length === PASSWORD_PROFILE.encodedBytes && phcPattern.test(value);
}
export type PasswordHashProfileStatus = "CURRENT" | "UNSUPPORTED";
export function inspectPasswordHash(value: unknown): PasswordHashProfileStatus {
  // Syntax/profile classification only; does not prove authenticity.
  // Unsupported includes malformed and unknown/legacy profiles: do not verify
  // or automatically replace them. Rehash only after proof under approved profile.
  return isApprovedPasswordHash(value) ? "CURRENT" : "UNSUPPORTED";
}

function validInput(value: unknown): value is string {
  // Bound before scanning/encoding. Reject unpaired UTF-16 surrogate code
  // units rather than silently replacing them. Preserve exact UTF-8 input:
  // no trim, case fold, normalization, or silent truncation.
  return typeof value === "string" && value.length > 0 &&
    value.length <= MAX_PASSWORD_BYTES && !/[\uD800-\uDFFF]/u.test(value) &&
    Buffer.byteLength(value, "utf8") <= MAX_PASSWORD_BYTES;
}

let active = 0;
async function bounded<T>(operation: () => Promise<T>): Promise<T> {
  // Shared across hash + verify in this process/module; no waiting queue of
  // passwords and no caller-configurable resource parameters. Limit is per
  // process, NOT fleet-wide. Keep the slot until native work has settled.
  if (active >= MAX_CONCURRENT_PASSWORD_OPERATIONS) throw new PasswordHashError("PASSWORD_HASH_BUSY");
  active += 1;
  try { return await operation(); }
  catch { throw new PasswordHashError("PASSWORD_HASH_UNAVAILABLE"); }
  finally { active -= 1; }
}
function derive(password: Buffer, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve,reject)=>{
    argon2(PASSWORD_PROFILE.algorithm,{
      message:password,nonce:salt, memory:PASSWORD_PROFILE.memoryKiB,
      passes:PASSWORD_PROFILE.passes,parallelism:PASSWORD_PROFILE.parallelism,
      tagLength:PASSWORD_PROFILE.digestBytes,
    },(error,digest)=> {
      if (error) { reject(new PasswordHashError("PASSWORD_HASH_UNAVAILABLE")); return; }
      if (!Buffer.isBuffer(digest) || digest.length !== PASSWORD_PROFILE.digestBytes) {
        if (Buffer.isBuffer(digest)) digest.fill(0);
        reject(new PasswordHashError("PASSWORD_HASH_UNAVAILABLE")); return;
      }
      resolve(digest);
    });
  });
}
const encode=(value:Buffer)=>value.toString("base64").replace(/=+$/,"");

export async function hashPassword(password: unknown): Promise<string> {
  if (!validInput(password)) throw new PasswordHashError("INVALID_PASSWORD_INPUT");
  return bounded(async()=>{
    const bytes=Buffer.from(password,"utf8");
    let salt:Buffer|undefined, digest:Buffer|undefined;
    try {
      salt=randomBytes(PASSWORD_PROFILE.saltBytes);
      digest=await derive(bytes,salt);
      const hash=prefix+encode(salt)+"$"+encode(digest);
      if (!isApprovedPasswordHash(hash)) throw new PasswordHashError("PASSWORD_HASH_UNAVAILABLE");
      return hash;
    } finally {
      bytes.fill(0); salt?.fill(0); digest?.fill(0);
    }
  });
}

export async function verifyPassword(password: unknown, encodedHash: unknown): Promise<boolean> {
  // Invalid data and unsupported hashes fail before admitting expensive
  // work. This primitive is NOT an account enumeration-resistant login flow.
  if (!validInput(password) || !isApprovedPasswordHash(encodedHash)) return false;
  return bounded(async()=>{
    const bytes=Buffer.from(password,"utf8");
    let salt:Buffer|undefined,expected:Buffer|undefined,digest:Buffer|undefined;
    try {
      const start=prefix.length;
      salt=Buffer.from(encodedHash.slice(start,start+22),"base64");
      expected=Buffer.from(encodedHash.slice(start+23),"base64");
      if (salt.length!==PASSWORD_PROFILE.saltBytes || expected.length!==PASSWORD_PROFILE.digestBytes) return false;
      digest=await derive(bytes,salt);
      return timingSafeEqual(expected,digest);
    } finally {
      bytes.fill(0); salt?.fill(0); expected?.fill(0); digest?.fill(0);
    }
  });
}
