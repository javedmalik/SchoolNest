# School Nest — Phase 01F authentication and authorization consolidated update
**Base:** accepted Phase 01F-2A. Includes the previously supplied 01F-2B delta and a candidate implementation for remaining 01F work through 01F-7. No old migration has been edited. Do not apply on top of a mismatched branch; inspect Git diff first.

## Scope and status
| Stage | Included candidate | Status |
|---|---|---|
| 01F-1 / 2A | Existing global identities, members, verified contacts, closed credential store | Prior user acceptance; retained |
| 01F-2B | Native Argon2id, exact PHC, shared two-operation bound, benchmark | Included |
| 01F-3 | Password login, JWT access, opaque refresh rotation, family revocation, logout, password setup/change | Test-only implementation |
| 01F-4 | Verified-contact OTP login and password reset, hashed expiring challenges | In-process synthetic delivery only; SMS/email providers pending |
| 01F-5 | TOTP enrollment, encrypted factor, step replay prevention, one-use recovery codes, privileged factor requirement | Test-only implementation; real enrollment/recovery process pending |
| 01F-6 | School selection, active membership + school + role permission, existing tenant boundary and Prisma RLS canary; platform admin check | Test-only; business module permission catalog and administration pending |
| 01F-7 | Redis rate limiting, auth audit, owner-operated synthetic bootstrap, integration and regression gates | Test-only; production hardening pending |

These stage names are proposed grouping for the consolidated implementation. The original PRD scope is retained: later application work includes all school modules, permission matrix validation, verified onboarding, account management, mobile/web integration and external providers. This ZIP is a test acceptance candidate, not production-ready or a declaration that all implementation/operational work through 01F-7 has passed. Normal `pnpm dev` does NOT expose auth endpoints. The auth router mounts only in the isolated test harness; no production or dev auth runtime credentials provisioned. No public signup, platform CRUD, or real school onboarding endpoints are enabled. Synthetic bootstrap in verify-auth-test creates only test records and deletes them by generated IDs; it is not a real admin provisioning workflow.

## Installation — Windows PowerShell
1. Stop API and worker (Ctrl+C). Start Docker Desktop and PostgreSQL 19 as in previous phases. Check Git working tree clean; save backup of both databases and record current commit. Unzip into repository root (not a nested folder), retaining existing tracked files. Inspect `git diff` and `git status`.
2. From root, run:
   ```powershell
   pnpm install --frozen-lockfile
   pnpm check
   pnpm auth:benchmark
   pnpm infra:verify
   pnpm redis:verify
   pnpm queue:verify
   ```
   If the compiler or any previous test fails, stop. Do not upgrade dependencies beyond the lockfile.
3. **Create a new dedicated test auth login**. This is an additional security boundary, not a replacement for the existing four roles. As postgres, open Query Tool on **schoolnest_test** and run `apps/api/scripts/auth-test-role.sql` once. It checks PG19, role/db, no role overwrite, and denies dev CONNECT. The existing database PUBLIC CONNECT protections must already be present. In pgAdmin role properties, set a fresh distinct strong password for `schoolnest_test_auth` (or from a postgres psql session, use `\password schoolnest_test_auth`). Do not use the app/migrator password, or print or commit the password. Do not grant role membership, CREATE, BYPASSRLS, schema ownership, or dev access. If role already exists, stop and inspect instead of dropping it.
4. Configure the isolated test env:
   ```powershell
   Copy-Item .env.auth-test.example .env.auth-test
   node -e "const fs=require('node:fs'),c=require('node:crypto');const p='.env.auth-test';let s=fs.readFileSync(p,'utf8');for(const k of ['JWT','HMAC','MFA'])s=s.replace('SCHOOLNEST_AUTH_TEST_'+k+'_KEY=', 'SCHOOLNEST_AUTH_TEST_'+k+'_KEY='+c.randomBytes(32).toString('hex'));s=s.replace('SCHOOLNEST_REDIS_TEST_PASSWORD=', 'SCHOOLNEST_REDIS_TEST_PASSWORD='+fs.readFileSync('.redis-local/test.password','utf8').trim());fs.writeFileSync(p,s)"
   notepad .env.auth-test
   git check-ignore .env.auth-test
   ```
   Fill only the blank SCHOOLNEST_AUTH_TEST_DB_PASSWORD in Notepad, matching pgAdmin. Quote if needed under Node dotenv rules. Keep test secrets private; no real emails/phones. Do not rerun key generation on populated file; keys are deliberately separate and rotation is a future controlled procedure. Existing root .env retains all four database role passwords.
5. **Test migration first**:
   ```powershell
   pnpm db:migrate:test
   pnpm db:verify:test
   pnpm auth:verify:test
   ```
   The old database checks verify all prior migration checksums, role and tenant/RLS checks, and new auth table/function ACLs. The new command starts a short-lived loopback Express app, using real PostgreSQL 19 (test only), Prisma, test Redis 6382, and in-memory synthetic OTP capture. It produces no live SMS/email. It uses generated synthetic user/school IDs, checks read/write flows and removes those fixtures in finally. Stop if cleanup fails; inspect the indicated synthetic tag only in schoolnest_test. The auth integration command never connects to schoolnest_dev. Never point it at real data. No broad deletes, database reset, migration reset, or flush are required.
6. After acceptance: **do not run the dev migration yet**. Report all outputs without secrets and request controlled dev migration approval. The script requires explicit SCHOOLNEST_AUTH_DEV_MIGRATION_APPROVED=YES and re-verifies test DB, but a flag is not a substitute for reviewed integration results. New dev migration only creates closed schema; no dev runtime auth grant. Existing dev app remains denied. Git commit/push only when reviewed.

## HTTP contract (isolated test harness)
All paths prefixed /api/v1/auth. Strict request schemas, no query params, JSON success/error wrapper, no-store. Sensitive request/response bodies must never be logged. Bearer access token in Authorization, no browser cookies yet. School header is never authentication. Client passes school scope only when issued by /schools/select. Refresh returns unscoped JWT; reselect school. Access lifetime 5m, session absolute 7d, inactivity 30m (proposed). Refresh token opaque 256-bit secret, keyed digest stored, one-use rotation; replay revokes entire session. Serialize refresh at the future client; duplicate requests will revoke that family. Access tokens are checked against live session and user/credential state every protected call. No permission in JWT is trusted.

| Method | Route | Body / behavior |
|---|---|---|
| POST | /login | kind EMAIL or PHONE, value normalized, password |
| POST | /mfa/login | challengeId, proof, code (TOTP or recovery) |
| POST | /otp/request | phone (E.164) |
| POST | /otp/verify | challengeId, code |
| POST | /password/reset/request | kind, value |
| POST | /password/reset/confirm | challengeId, code, password |
| POST | /password/change | bearer; currentPassword, newPassword; revokes sessions |
| POST | /refresh | refreshToken |
| POST | /logout | bearer; {} |
| POST | /mfa/enroll | bearer; password; returns enrollment URI once |
| POST | /mfa/confirm | bearer; code; returns 8 one-time recovery codes and revokes prior sessions |
| GET | /schools | bearer; current active memberships |
| POST | /schools/select | bearer; schoolId; scoped access token |
| GET | /tenant | scoped bearer plus X-School-Id; RLS canary count |
| GET | /tenant/manage-check | scoped bearer plus X-School-Id; live school.manage |
| GET | /platform/check | bearer; active platform administrator with MFA |

Password policy proposed: min 15 Unicode characters, max 128 and max 512 bytes, no trimming, small local blocklist only; no silent truncation. Password verification uses approved profile and synthetic dummy for unknown accounts. Explicit one-time challenge expiry 5 minutes and maximum 5 wrong attempts. TOTP ± one time step with strict monotonic replay prevention; AES-256-GCM with user-bound AAD; recovery tokens keyed digest. Privileged roles (management, school admin, accountant, HR admin, platform admin) require password with MFA; phone-only sessions denied. Admin seeded only in synthetic test fixture. No default user, credential, or grant to the tenant app. Role catalog is preliminary, only school.read and school.manage are seeded; explicit permissions for business modules must follow PRD and owner review.

## Security gates and pending decisions
- Actual PostgreSQL 19 migration + Prisma + Redis integration on your machine, migration rollback rehearsal, actual ACL inspection and GitHub CI: **pending user run**. Embedded PostgreSQL compatibility test is not PG19 verification. It only exercised DDL and service flows with guard adaptations in scratch.
- Real SMS/email provider, DLT/consent and sender configuration, abuse budget, delivery queue/outbox and non-enumerating asynchronous delivery, provider outage/retry tests: **pending**. Test capture is not an external provider. Unknown identity gets generic response shape; production timing/side-channel testing pending. No credentials/OTP in logs or BullMQ.
- Web/mobile OAuth-style token transport decision: no browser token persistence design here. Approve HttpOnly secure cookie/CSRF or BFF, mobile OS secure storage, token rotation coordination, TLS/proxy trusted boundaries before exposing real API. No insecure localStorage recommendation.
- Production auth role creation, narrowed column/function ACL and threat model, dedicated Redis rate-limit capacity, user-centric cross-identifier/tenant throttling, audit retention and protected append-only export, session/challenge/token cleanup, multi-instance key management/rotation, password breach screening, stronger admin step-up/WebAuthn, recovery and factor replacement controls, account suspension race tests, account lifecycle and verified registration/invitation, full RBAC matrix and permissions, self-service session management, admin onboarding and dual-control approval: **pending**. Real MFA recovery and privileged bootstrap require separate policy; no bypass route.
- Security testing: VAPT, dependency/supply-chain scans, JWT fuzzing, SQL ACL/column grants, RLS negative tests on actual domain tables, CSRF/XSS, rate-limit and outage testing, parallel refresh and password change/reset races, load/lock/latency tests, audit tamper test, restore and secrets rotation. Do not treat regression tests as a penetration test.
- Proposed access/session durations, rate-limit thresholds, roles and recovery code policy require user/product approval. Current implementation rate limits only test Redis using fixed windows; IP and subject keyed; test-only raw IP never stored. Redis unavailable => HTTP 503, no fallback.
- Benchmark: scratch Linux Node v24.24.0, 10 iterations, approved 64 MiB/3/p=1, prior run hash p95 343.8 ms and verify p95 279.7 ms; sampled RSS peak 183.4 MiB. Not an SLA, benchmark your Windows machine and anticipated server. Keep KDF concurrency 2 per process until load-tested.

## Verification record
Scratch validation includes TypeScript/build/lint, existing and new unit tests, Prisma schema validate, embedded SQL and service exercises. No Windows PostgreSQL 19 or Docker Redis live test was run here. The integrated test command is supplied for your machine; its result must be reported before the development migration. Keep Phase 01F status as IMPLEMENTATION CANDIDATE / TEST ACCEPTANCE PENDING.
