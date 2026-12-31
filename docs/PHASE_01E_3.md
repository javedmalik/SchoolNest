# Phase 01E-3 — Express.js tenant context and Prisma transaction isolation
31 December 2026 | Test-first foundation | No new database migration

## Scope and security decisions

Retain the accepted Phase 01E-2 migration, native PostgreSQL 19, modular Express
API, existing Prisma 7.10.1 adapter, Redis/BullMQ worker and monorepo. No new
package, secret, migration, Docker service, or database role. No actual school
registry access, authentication provider, membership table, public tenant
endpoint, or production permission is introduced. The user approved building
the foundation; the contract below is the proposed implementation, not approval
to enable live school data.

### Request boundary

1. A trusted server-side authority authenticates the request and returns a
   verified canonical actor UUID. There is no implicit identity, header-based
   impersonation, default school, or platform-admin bypass.
2. Exactly one `X-School-Id` header selects a canonical lowercase UUID; duplicate,
   joined, missing, or malformed values are rejected. A selector is NOT authorization.
3. The authority must return a membership decision matching both actor and
   selected school, with active membership and active school. Failure is denied.
4. The middleware creates a frozen scope in a private request-keyed WeakMap.
   No public setter or global tenant state; cleanup on response finish/close,
   with aborted requests rejected. Repeated authorization on a request invalidates it.
5. A trusted service invokes the transaction runner with that exact request.
   A missing or expired scope fails before any database operation.

| Condition | HTTP | Error code |
| --- | --- | --- |
| Authentication absent/invalid | 401 | AUTHENTICATION_REQUIRED |
| Missing, malformed or repeated selector | 400 | INVALID_TENANT_SELECTOR |
| Unauthorized, inactive or invalidated membership/scope | 403 | TENANT_ACCESS_DENIED |
| Authority unavailable | 503 | TENANT_AUTHORITY_UNAVAILABLE |
| Unsafe connection or transaction scope | 503 | TENANT_TRANSACTION_REJECTED |

The injected authority interface is NOT a real login implementation. The isolated
test uses synthetic authority data only. Future phases must verify credentials,
session revocation, current membership/school status and operation-specific
permissions at the appropriate boundary. Do not mount the middleware on public
tenant endpoints or add CORS allowance for the selector before those gates.

### Prisma transaction boundary

- One interactive transaction acquires one connection. Confirm actual
  database, session/current role, PostgreSQL major, non-superuser/non-BYPASSRLS,
  active RLS on both canary relations, and absent/empty pre-existing context.
  The runner currently permits only schoolnest_test / schoolnest_test_app.
- Parameterized `SELECT set_config('schoolnest.school_id', <bound value>, true)`
  sets transaction-local context; read back `schoolnest.current_school_id()`
  before and after the awaited service operation. Never use session-level SET.
- Only the two synthetic typed Prisma delegates appear on the callback facade;
  no root Prisma client, raw SQL methods or school registry model is exposed
  through that interface. This is a trusted server-code convention, not a JS
  sandbox. No production DML permissions are added.
- Commit only after callback success and final scope check; exceptions roll back.
  Do not return a transaction client, lazy query, or stream; await all work
  and return HTTP success only once the transaction has completed.
- Reject nested or concurrent transactions on the same request; independent
  requests get independent transactions. Acquisition wait 2s, transaction
  timeout 5s. Use short database operations, no external AI/HTTP/file calls
  inside the transaction. The existing API pool remains unchanged.
- The GUC is a row-filter context, not proof of authentication. Arbitrary SQL
  execution by a compromised runtime role could change it. RLS is defense in
  depth; future reviewed repositories, parameterized queries, membership and
  per-action authorization, tenant-scoped composite FKs, and negative tests
  remain mandatory. A stale connection context fails closed: investigate and
  close/recreate the affected pool; never silently overwrite it.

## Apply the delta

Extract only the supplied relative paths over the existing School Nest
repository. Preserve ignored .env files and existing migrations. The raw
RLS verification script incorporates the already accepted PostgreSQL 19
ON DELETE RESTRICT SQLSTATE 23001 correction; orphan FK violations continue
to require 23503. The script's diagnostic contains only static SQL and SQLSTATE,
not bound values. Never edit an already-applied migration.

## Gate A: schoolnest_test first

From the repository root (PowerShell), with PostgreSQL 19 running on the
configured local port and existing local secrets:

```powershell
$env:TURBO_TELEMETRY_DISABLED = "1"
pnpm check
pnpm infra:verify
pnpm db:verify:test
```

Stop on any nonzero exit code. Expected 65 automated tests (48 API, 6 queue,
4 worker, 7 infrastructure); all prior database checks must still succeed.
The database verification adds these lines:

```text
PASS: test — synthetic authority rejects unauthenticated and foreign-school requests
PASS: test — Prisma transaction-local scope and typed parent/child operations; fixture rolled back
PASS: test — same PostgreSQL backend reused across tenants; no context leakage after rollback/read-only commit
PASS: Phase 01E-3 test database foundation
```

The new verifier uses actual Prisma with a dedicated single-connection pool,
asserts the same backend PID, writes randomly generated canaries only in a
deliberate rollback transaction, then confirms their absence. The second
tenant performs a read-only transaction; separate existing raw SQL RLS
checks demonstrate actual cross-tenant read/write denial with both tenants'
canaries present. No fixture commits or real school rows. No new migration:
use verify, not migrate, reset, db push or migrate dev.

## Gate B: development regression (only after Gate A passes)

```powershell
pnpm db:verify:dev
pnpm redis:verify
pnpm queue:verify
```

The development DB check performs only catalog and read/denial checks; it
does not call the Prisma tenant fixture runner or grant any access. Expected
`PASS: Phase 01E-3 dev database foundation`. With API and worker running in
separate terminals, verify health and smoke:

```powershell
Invoke-RestMethod http://127.0.0.1:4000/health/live
Invoke-RestMethod http://127.0.0.1:4000/health/ready
pnpm queue:smoke:dev
git status --short
git diff --check
git diff --stat
```

Expect liveness/readiness 200, both dependencies up, synthetic worker probe
PASS. Review new files individually, ensure .env, .env.redis-test,
apps/api/.env, apps/worker/.env and .redis-local passwords remain ignored,
and no migration/schema/lockfile changes. Commit only the listed delta
after verification; push normally and confirm GitHub Actions passes.

## Acceptance checklist

- [ ] Existing lint/typecheck/build, 65 automated tests and Prisma validate pass.
- [ ] All 12 infrastructure checks pass.
- [ ] Test migration checksums/status match Phase 01E-2.
- [ ] Test RLS policies, FORCE, runtime ACL, missing/malformed context, composite FK and cross-tenant denial pass.
- [ ] Synthetic authority rejects anonymous and foreign-school requests.
- [ ] Actual typed Prisma canary writes and reads are correctly scoped, then rolled back.
- [ ] Same backend PID reused; no context retained after rollback or read-only commit.
- [ ] Development verification remains read-only; development app still denied registry and synthetic data.
- [ ] API and Redis/worker regressions pass.
- [ ] No secrets tracked; clean Git tree after commit and CI green.

The automated test suite does not certify production tenant isolation.
Real PostgreSQL 19 integration is required on the project owner's local
schoolnest_test before moving to Gate B. No real identity provider yet;
session, membership, RBAC, real domain RLS and authorization integration
remain mandatory subsequent work.
