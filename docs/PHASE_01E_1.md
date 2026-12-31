# Phase 01E-1 — School tenant master database foundation
Baseline: Phase 01D commit 7c27eef; PostgreSQL 19 local native Windows, Prisma 7.10.1, Node 24, Redis only in Docker. No dependency upgrades or additional services.

## Scope and proposed design choices
The PRD's School (tenant) entity and cross-school isolation requirements are retained. School is the provisional tenant boundary (not branch, group, user or subscription). Independent legal schools are separate tenants; SchoolGroup and branch design remain subject to the blueprint decision register. This checkpoint only adds the platform-owned registry; there is **no tenant onboarding API, no school access granted to the runtime role, no data seed, and no tenant business records**.

| Database field | Type / constraint | Purpose |
| --- | --- | --- |
| school_id | UUID primary key; database gen_random_uuid() | Stable internal tenant identifier, never authorization by itself |
| school_code | varchar(48), unique, 3–48 lowercase ASCII letters/digits separated by single hyphens | Canonical human lookup code; not authentication or a secret |
| name | varchar(200), nonblank, trimmed of spaces | School display name (Unicode supported) |
| region | varchar(100), nullable, nonblank when present | Optional geographic label, not data residency or hosting selection |
| timezone | varchar(64), nonblank, default Asia/Kolkata | India-first proposed default; actual IANA zone validation required before accepting user input |
| status | enum PENDING / ACTIVE / SUSPENDED / ARCHIVED; default PENDING | Proposed lifecycle vocabulary only; transitions, suspension, plan access and archival policy are deferred |
| version | integer >0, default 1 | Optimistic concurrency token; increment and match in future writes, not an automatic DB counter |
| created_at / updated_at | timestamptz(3), defaults CURRENT_TIMESTAMP, order check | Absolute timestamps; both initial defaults use the database clock to avoid client/server clock skew; future writes must explicitly set updated_at with database time |

Primary key and globally unique code are the only indexes needed now; no speculative indexes. School code and status conventions are proposed implementation choices, not new PRD requirements. Never use code or UUID alone as an authorization credential. Treat ID as immutable in later business services; migration does not prohibit owner updates. PRD board, plan, slab, branding, branch, school group, academic year, actor IDs and audit history will be modeled in their respective identity/platform/academic phases, not silently removed. Existing infrastructure-only DatabaseFoundation row and health endpoint remain unchanged; its schemaVersion=1 identifies the Phase 01C probe contract, not the total number of migrations.

## Database safety
- Additive transactional migration 20261230000200_school_master; original migration unchanged. Native PostgreSQL >=19 and <20 guard, exact schoolnest_test/schoolnest_dev and matching migration identities, no production targets.
- Migration owner owns the table and enum. REVOKE all from PUBLIC and matching app on both. No runtime table/column/type access, not even SELECT. app can still read database_foundation. Existing migration history stays migrator-only.
- Phase 01E-1 intentionally relies on zero runtime grants. This is **not** implemented RLS or cross-school isolation. Before granting any runtime access, Phase 01E-2 must design RLS and tenant-scoped composite keys/FKs for school-owned data, and Phase 01E-3 must use verified membership and transaction-local context before tenant API exposure. Platform-only registry access needs a narrow separate workflow.
- No actual school/child data, no automatic seed or deletion; no resetting schema, db push or migrate dev. Test-only fixture writes use a single test-migrator transaction, SAVEPOINTs for expected SQLSTATEs and unconditional rollback. A read verifies the synthetic codes are absent. Dev verification only reads catalog, privilege metadata and existing health probe; applying the migration performs only additive DDL.
- The existing dev-migration command verifies the test migration history checksums, registry constraints, synthetic rollback, and app denial before allowing dev deployment. Do not bypass it by running Prisma directly. Checksums cover both migration files; preserve LF migration bytes.
- The four existing db scripts now explicitly load the ignored root .env, avoiding the prior ambiguous relative env-file messages; Prisma CLI runs with apps/api cwd. Keep four existing distinct role credentials; no new keys. Redis verifier remains unchanged.

## Apply (Windows PowerShell, project root)
Stop API and worker before code update/re-generation. Extract only delta files over the verified Phase 01D checkout. Do not replace private environment files or edit the old migration. Ensure root .env exists. Keep PostgreSQL and both Redis containers running.

```powershell
$env:TURBO_TELEMETRY_DISABLED = "1"
pnpm install --frozen-lockfile
pnpm check
pnpm infra:verify
```

Expected 47 automated tests (30 API, 6 queue, 4 worker, 7 infrastructure), no failures, Prisma schema valid, 12 live PostgreSQL infrastructure checks. Stop on any failure.

### Gate A — TEST ONLY (first)
```powershell
pnpm db:migrate:test
pnpm db:verify:test
```
Both commands must return exit code 0. Expected messages include:
- PASS: Prisma migrate deploy — schoolnest_test (migrate command only)
- PASS: test — PostgreSQL 19 identities and isolation
- PASS: Prisma migrate status — schoolnest_test
- PASS: test — school registry schema, keys, lifecycle and PUBLIC privileges
- PASS: test — synthetic school defaults, constraints and rollback
- PASS: test — Prisma adapter and typed foundation row
- PASS: test — school registry denied to runtime (table, column, type and actual query)
- PASS: test — runtime read-only privileges and migration history denied
- PASS: Phase 01E-1 test database foundation

These scripts verify exact migration checksums, catalog/keys/check constraints, literal lifecycle enum, and table/column/type privilege absence. Tests check distinct UUIDs, required fields/defaults, duplicate ID/code, invalid code/name/region/timezone/version/status, overlong code, NULL name, timestamp order, and rollback. If any failure, stop. Do not touch dev, do not use migrate reset, do not edit an applied migration, and do not use migrate resolve without diagnosing and reviewing the database state.

### Gate B — DEV (only after Gate A PASS)
Take a local logical backup of schoolnest_dev via pgAdmin using the authorized database administrator if it contains any data you need to retain. Preserve all existing records. Then:
```powershell
pnpm db:migrate:dev
pnpm db:verify:dev
```
The first command automatically re-verifies schoolnest_test before deployment. Expected same dev identity/catalog/typed heartbeat/ACL checks and PASS: Phase 01E-1 dev database foundation. No synthetic test rows written in dev.

### Gate C — regression and Git
```powershell
pnpm redis:verify
pnpm queue:verify
pnpm audit
```
Start API and worker in separate terminals. Health/live and health/ready must return 200 (database and Redis up). From another terminal run pnpm queue:smoke:dev; expect synthetic job processed. No tenant route exists. Review git status --short --untracked-files=all and git diff --check. Review staged files and ensure no private .env*, .redis-local, generated Prisma, node_modules or compiled outputs are tracked (template files excepted). Commit only this delta and push after all local tests pass; CI checks must pass.

### Optional read-only pgAdmin inspection (test or dev, migrator connection)
```sql
SELECT current_database(), current_user;
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema='schoolnest' AND table_name='schools'
ORDER BY ordinal_position;
SELECT count(*) AS school_count FROM schoolnest.schools;
```
Fresh Phase 01D environments should have zero schools after migration. The verifier performs no purge; existing rows, if any, are preserved. Do not insert actual school records or grant API access manually.

## Stop point
Send Gate A results before running Gate B if you prefer supervised verification. Final sign-off requires both database targets, regression, clean Git and CI. PostgreSQL 19 runtime migrations are a mandatory local gate; automated CI does not provision PostgreSQL 19. No claims of production readiness.
