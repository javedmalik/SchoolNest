# Phase 01F-2B — Argon2id password hashing and verification service
31 December 2026 | Test-first, no database schema change

## Approved architecture and implementation decisions

Phase 01F-2A accepted by owner. School Nest-managed authentication,
Argon2id memory 65,536 KiB (64 MiB), 3 passes, parallelism 1,
16-byte random salt, 32-byte digest, canonical PHC profile. No change
to prior migrations, existing Prisma model, runtime permissions, API,
Redis/BullMQ, native PostgreSQL 19 or Docker Redis setup.

Implementation selects native asynchronous node:crypto argon2 (Node 24.7+
official API; tested in Node 24.24.0). This avoids a third-party dependency,
native NPM addon, install scripts or lockfile changes. Root engine minimum
becomes Node 24.7.0; use the latest patched Node 24 LTS, not older releases.
CI already uses Node 24. Windows must be locally verified; no native Windows
test was possible in this workspace. The Node API may be unavailable in a
nonstandard crypto build; errors fail closed. No fallback hashing algorithm.

References:
- Node crypto API: https://nodejs.org/download/docs/v24.20.0/api/crypto.html
- RFC 9106 (Argon2, known-answer vector in 5.3): https://www.rfc-editor.org/rfc/rfc9106.html
- OWASP password storage: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html

## Module boundary and contract

apps/api/src/modules/authentication/password-hashing.ts
- hashPassword(unknown): Promise<string> — asynchronous Argon2id using
  cryptographically random salt; returns approved 97-byte canonical PHC.
- verifyPassword(unknown, unknown): Promise<boolean> — strict profile check
  BEFORE KDF; computes digest from exact UTF-8 bytes with fixed parameters;
  constant-time fixed-length digest comparison via timingSafeEqual.
- isApprovedPasswordHash(unknown) / inspectPasswordHash(unknown) — format and
  profile classification only; CURRENT or UNSUPPORTED (also includes malformed).
  No weak/legacy hash verification, no automatic rehash or fallback. When a
  second profile is approved, introduce explicit bounded allowlist and
  additive SQL CHECK migration. Rehash only after real password verification.
- Invalid hash or password input returns false for verification. Hash creation
  rejects invalid input with static INVALID_PASSWORD_INPUT. Native errors
  are replaced by PASSWORD_HASH_UNAVAILABLE, no raw error/stack/profile/input
  in messages. Excess work returns static PASSWORD_HASH_BUSY; caller must
  handle it as transient capacity failure, not invalid password.
- No trimming, case folding, silent truncation or Unicode normalization.
  Reject malformed UTF-16; enforce nonempty and max 512 UTF-8 bytes with
  early code-unit bound. This is a technical resource ceiling, NOT the full
  password policy. 128 four-byte Unicode characters fit; length policy,
  breached password checks, setup/recovery and other rules are 01F-2C/D.
- Clear owned password, salt and digest buffers after use. JS strings and
  native copies cannot be reliably erased; never promise full memory erasure.
- No import into app.ts or server.ts, no endpoint, JWT, OTP, session, user
  activation or app credential grant. No authentication decisions here.
  Future login must perform uniform account errors and suitable dummy work,
  account state checks, authorization, rate limiting, audit, MFA and session
  security. This primitive deliberately returns fast on malformed inputs and
  does not on its own prevent account enumeration.

## Cost and resource strategy

Shared in-process cap: two simultaneously active hash or verify operations,
no internal queue of password work. Excess request is rejected immediately.
Release only after native asynchronous work settles (do not free capacity
early on timeout). Two operations need approximately 128 MiB of Argon2
workspace, plus process/allocator overhead. Native crypto uses background
worker resources; hashing does not have zero CPU cost and can contend with
other work. Limit is per process, not per machine/fleet, and does not replace
rate limiting. Before real login, benchmark with expected API load, Redis,
container/host memory limits and multiple API replicas. Do not weaken
profile or increase capacity without reviewed evidence.

Benchmark command: pnpm auth:benchmark. No connection to DB, Redis, network
or .env. Synthetic random input only; 10 serial hash, 10 serial verify,
10 paired hash+verify after warmup, at most two active. Reports timings and
process RSS, no hashes/passwords. Small sample p95 effectively max;
machine-specific results, not production SLA. Use repeated, longer load
tests before production. Proposed initial engineering review thresholds:
serial p95 <=500 ms, paired p95 <=1000 ms on intended deployment hardware,
and sufficient memory headroom without swap/OOM. If missed, investigate
hardware/concurrency and rerun; do not change approved profile silently.

Workspace measurement (Linux x64, Node v24.24.0, OpenSSL 3.5.10,
9 available logical parallelism; no production workload):
| Case | Samples | p50 ms | p95 ms |
| --- | ---: | ---: | ---: |
| Sequential hash | 10 | 231.5 | 343.8 |
| Sequential verify | 10 | 225.6 | 279.7 |
| Concurrent hash + verify pair (both complete) | 10 | 230.0 | 271.6 |

Paired throughput 8.2 operations/second; process initial RSS 54.0 MiB,
sampled peak/process high water 183.4 MiB. This is not a guarantee; local
Windows and eventual server measurements are required.

## Database verification (test first)

No migration. Previous five migration bytes unchanged. Updated existing
test fixture verifier integrates actual service: generates two real
Argon2id hashes of random synthetic inputs, verifies both cryptographically
before BEGIN, inserts/replaces the hashes solely inside rollback-only
schoolnest_test owner transaction, checks SQL accepted exact initial hash
without selecting it, and confirms complete rollback. No real credential,
password, hash output, seed or account activation. Negative PHC fixtures
still exercise SQL CHECK, not auth. Actual test migrator guard precedes work.
Dev never invokes this fixture and stays read-only. Existing runtime hash
denial, user/membership, RLS and Prisma tests retained. Native PostgreSQL
19 integration must be run by project owner; embedded compatibility
validation is not certification of the Windows PG19 deployment.

From repository root PowerShell, extract only eight paths, preserve secrets,
lockfile, Prisma schema and migrations:

```powershell
node -v
$env:TURBO_TELEMETRY_DISABLED = "1"
pnpm check
pnpm auth:benchmark
pnpm infra:verify
pnpm db:verify:test
```

Expected 89 automated tests (72 API, 6 queue, 4 worker, 7 infrastructure).
ESLint, typecheck, build, Prisma generate/validate pass. Test checks include
RFC known-answer vector, exact PHC, correct/incorrect password, salt
uniqueness, direct native interoperability, malformed/unsafe profile,
Unicode/byte boundary and shared capacity. Benchmark must complete; share
numeric results only. All 12 infrastructure checks and prior database
checks pass, plus:

```text
PASS: test — real Argon2id service hash accepted by existing credential constraint (synthetic only)
PASS: test — versioned credential replacement and complete fixture rollback
PASS: test — credential runtime table, column and password hash access denied
PASS: Phase 01F-2B test database foundation
```

Stop if any failure. No db:migrate:test/dev, db push, migrate dev/reset,
new grants, credentials or real auth routes. Only after test acceptance:
pnpm db:verify:dev (read-only), Redis/queue/API/worker regression, verify
secret files ignored, migration/lockfile unchanged, commit only eight delta
files, push and CI. No developer DB migration.

Next: 01F-2C password policy and compromised-password checks. No public
authentication until credential access, verification, rate limits, account
state, sessions, MFA, audit and tenant authorization fully verified.
