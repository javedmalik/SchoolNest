import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { generateSecret, generateSync, generateURI } from "otplib";
import { isCanonicalTenantId } from "../../common/tenancy/tenant-context.ts";

export function readAuthKeys(env: NodeJS.ProcessEnv) {
  const keys = ["JWT", "HMAC", "MFA"].map(k => env[`SCHOOLNEST_AUTH_TEST_${k}_KEY`]);
  if (env.NODE_ENV !== "test" || keys.some(k => !k || !/^[a-f0-9]{64}$/.test(k)) || new Set(keys).size !== 3)
    throw new Error("Invalid isolated auth test keys.");
  return { jwt: Buffer.from(keys[0]!, "hex"), hmac: Buffer.from(keys[1]!, "hex"), mfa: Buffer.from(keys[2]!, "hex") };
}
export type AuthKeys = ReturnType<typeof readAuthKeys>;
export const randomToken = () => randomBytes(32).toString("base64url");
export const randomCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
export const digest = (key: Buffer, namespace: string, value: string) => createHmac("sha256", key).update(namespace + "\0" + value).digest("hex");
export const equal = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
export function seal(key: Buffer, user: string, secret: string) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(user));
  return Buffer.concat([iv, c.update(secret, "utf8"), c.final(), c.getAuthTag()]).toString("base64url");
}
export function unseal(key: Buffer, user: string, value: string) {
  const bytes = Buffer.from(value, "base64url");
  const c = createDecipheriv("aes-256-gcm", key, bytes.subarray(0,12));
  c.setAAD(Buffer.from(user)); c.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([c.update(bytes.subarray(12,-16)), c.final()]).toString("utf8");
}
export function newFactor(user: string) {
  const secret = generateSecret();
  return { secret, uri: generateURI({ issuer: "School Nest TEST", label: user, secret }) };
}
export function totpStep(secret: string, code: string, now = Date.now()) {
  if (!/^\d{6}$/.test(code)) return null;
  const step = Math.floor(now / 30_000);
  for (const n of [step, step - 1, step + 1]) {
    if (equal(code, generateSync({ secret, epoch: n * 30 }))) return n;
  }
  return null;
}
export function tokenCodec(key: Buffer) {
  const issuer = "school-nest-test", audience = "school-nest-api-test";
  return {
    issue: (user: string, sid: string, school: string | null = null) => new SignJWT({ sid, school })
      .setProtectedHeader({ alg: "HS256", typ: "at+jwt" }).setIssuer(issuer).setAudience(audience)
      .setSubject(user).setIssuedAt().setExpirationTime("5m").sign(key),
    async verify(token: string) {
      try {
        const { payload } = await jwtVerify(token,key,{ algorithms:["HS256"],typ:"at+jwt",issuer,audience,
          requiredClaims:["sub","sid","school","exp","iat"],maxTokenAge:"5m" });
        if (!isCanonicalTenantId(payload.sub) || !isCanonicalTenantId(payload.sid) ||
          (payload.school !== null && !isCanonicalTenantId(payload.school))) return null;
        return { user: payload.sub, sid: payload.sid, school: payload.school as string | null };
      } catch { return null; }
    }
  };
}
export function passwordPolicy(password: string) {
  return [...password].length >= 15 && [...password].length <= 128 && Buffer.byteLength(password) <= 512 &&
    !/[\uD800-\uDFFF]/u.test(password) && !/^(password|schoolnest|123456|qwerty|letmein)/i.test(password);
}
