# Phase 01F-2A — Secure Credential and Authentication Database Foundation
31 December 2026 | Test-first | One additive migration

## Approved architecture and boundary

Phase 01F-1 accepted by owner: 72 tests and all local/CI checks pass.
Owner approved School Nest-managed authentication with Argon2id initially
64 MiB (65,536 KiB), t=3, p=1, subject to benchmarking. Retain the modular
Express/TypeScript monolith, PostgreSQL 19, Prisma 7.10.1, Redis/BullMQ,
native API/PostgreSQL and Docker-only Redis local workflow. Remain compatible
with global users, login identifiers, multi-school memberships and the
existing deny-by-default tenant isolation foundation.

This checkpoint is database only. No hashing library, user/password setup
endpoint, password verification, OTP, session, MFA, role or provider API.
No real passwords, credentials, contact data or seeds. Future phases must
use a vetted library, cryptographically random salts, bounded async hashing
concurrency, compromised-password blocking, rate limits, generic failures,
security audit, secure recovery and appropriate session/MFA checks before
any public login. Never implement cryptography manually.

## New table

schoolnest.password_credentials (global, one optional row per user).
The existing User model has an optional PasswordCredential relation.
OTP-only accounts do not require a credential. No school-specific passwords.

| Column | SQL | Default/constraint |
| --- | --- | --- |
| user_id | uuid | PK and FK to users; RESTRICT update/delete |
| password_hash | text COLLATE "C" | required; initially approved encoded profile only |
| password_changed_at | timestamptz(3) | CURRENT_TIMESTAMP |
| must_change_password | boolean | true |
| version | integer | 1; positive |
| created_at | timestamptz(3) | CURRENT_TIMESTAMP |
| updated_at | timestamptz(3) | CURRENT_TIMESTAMP |

Proposed implementation defaults: reset required by default, one credential
per global account, FK RESTRICT rather than cascade. The default reset flag
must be addressed by the future verified setup/reset workflow; no current
authentication session is issued. The database stores lifecycle metadata
but does not enforce identity ownership, password history, active account
eligibility, password policy or authorization. Future write operations
must explicitly advance timestamps and version and enforce concurrency.
No new secondary index: the PK handles credential lookup by user.

## Password hash format and benchmarking

The hash column accepts only a canonical 97-byte Argon2id PHC-shaped string:
version 19 (Argon2 algorithm version, not the PostgreSQL version),
m=65536,t=3,p=1, unpadded standard Base64, 16-byte salt and 32-byte digest.
No raw password, reversible encryption or standalone digest. The CHECK
validates syntax and approved profile, not cryptographic authenticity.
A random base64 string of the right shape can pass; the application MUST
generate and verify using a vetted Argon2id implementation, not trust input
that merely looks like a hash. Treat even encoded hashes as sensitive:
no logs, HTTP outputs, general repository read or error detail.

For safety, the initial database CHECK uses an exact profile rather than
permitting unbounded parameters or weak algorithms. Before changing hashing
parameters, benchmark on target hardware and approve an additive migration
allowing only known safe profiles. During future rehash rollout, accept only
approved previous and new profiles; use an allowlist parser and explicit
resource ceilings before verification. Never edit an applied migration.
This is a chosen implementation boundary; real hashing will be Phase 01F-2B.

## Access control

Global authorization control plane protected by owner-only ACLs while closed,
consistent with Phase 01F-1. Existing tenant RLS/FORCE policies unchanged.
No app privileges including column grants; no PUBLIC grants; no new DB login,
security-definer function, view, policy or service credentials. The test and
dev runtime roles cannot SELECT even password_hash, let alone write.
Only migration owner for schema management and synthetic test fixtures.
Never use the migrator account as the normal API runtime. Later authentication
credential reader/writer must be narrowly authorized and reviewed; no blanket
SELECT grants or raw credential reads for tenant repositories.

## Migration verification

New append-only transactional migration:
20261231000300_password_credential_foundation.
Guards real DB identity, PG19, exact test/dev migrator and owner, no elevated
role flags. Previous four migration bytes unchanged. No seed/write of any
existing user, school or credential. Existing application roles unchanged.

db-local.mjs verifies the new migration checksum, catalog metadata, required
columns/defaults, key and FK, check constraints and owner-only ACLs, actual
runtime denial with 42501; all earlier identity and tenant tests retained.
Test fixture requires actual PG19 test migrator before any DML. It uses
random UUIDs and random PHC-shaped byte strings, not real password hashes,
and deliberately rolls back both users and credentials. Expected duplicate,
orphan, null, profile, timestamp, version and delete restrictions use
SAVEPOINT. PostgreSQL 19 RESTRICT deletion expects 23001 as in earlier gates.
No dev fixture DML. Never print PHC values (even synthetic) or driver error
detail. New table empty after migration, no seeded admin or password.

## Test first (Windows PowerShell)

Extract only seven relative paths in the ZIP into the existing repository.
Preserve all .env files, existing migrations, lockfile and Docker setup.
Verify only intended files changed.

```powershell
cd "D:\School SaaS\school-nest"
$env:TURBO_TELEMETRY_DISABLED = "1"
pnpm check
pnpm infra:verify
pnpm db:migrate:test
pnpm db:verify:test
```

Expected: 79 automated tests (62 API, 6 queue, 4 worker, 7 infrastructure);
all lint/typecheck/build/generate/validate and 12 infra checks pass.
The database commands require actual PostgreSQL 19 listening at the configured
port. All previous verification output must pass before final phase marker.

```text
PASS: Prisma migrate deploy — schoolnest_test
PASS: test — credential catalog, keys, defaults and owner-only grants
PASS: test — optional one-to-one credential, reset-required default and timestamps
PASS: test — approved Argon2id PHC profile, uniqueness, restricted FK and timestamp constraints
PASS: test — versioned credential replacement and complete fixture rollback
PASS: test — credential runtime table, column and password hash access denied
PASS: Phase 01F-2A test database foundation
```

Optional read-only migration-owner query on schoolnest_test:
```sql
SELECT current_database(), current_user;
SELECT count(*) AS credential_count FROM schoolnest.password_credentials;
```
Expected count zero in this unseeded foundation. Never SELECT password_hash
in pgAdmin or paste hashes/credentials into chat. Stop on failure; do not
reset, db push, migrate dev, edit migration or grant privileges to force pass.

## Development migration after separate owner approval

After test acceptance and development backup, the existing command
pnpm db:migrate:dev re-verifies the test gate. Then pnpm db:verify:dev.
Development migration is additive; dev verification is read-only.
No synthetic fixture writes in schoolnest_dev. Confirm prior migration
checksums unchanged, credential runtime denial, all RLS/Prisma checks,
API/Redis/BullMQ regression, ignored secrets, staged seven-file delta,
Git commit/push and CI. CI only checks static/unit automation, not the local
PG19 database. Actual project owner's native PG19 gate remains mandatory.

## Acceptance

- [ ] 79 automated tests and all build/schema checks pass.
- [ ] All 12 PostgreSQL infrastructure checks pass.
- [ ] Test migration and repeated verification pass; five checksums match.
- [ ] Credential columns, defaults, PK/FK and owner-only ACLs verified.
- [ ] OTP-only user needs no credential; one credential per user.
- [ ] Wrong PHC profile/encoding, duplicates, orphan, invalid metadata denied.
- [ ] Restricted account deletion confirmed.
- [ ] Synthetic version update and complete rollback confirmed.
- [ ] Runtime table/column access and actual hash read denied.
- [ ] Previous identity, RLS and Prisma transaction isolation checks pass.
- [ ] Separate approval before dev migration.

Next checkpoint: 01F-2B select and verify the Argon2id library for Node 24,
Windows and Linux, implement async hashing/verification and bounded concurrency,
benchmark the approved profile, use real test hashes purely in test service
code and never persist a real credential. Password policy, secure setup,
rate limits, audit, sessions, MFA and identity resolution remain gated.
