# Phase 01E-2 — PostgreSQL RLS and tenant isolation foundation

Baseline: accepted Phase 01E-1; PostgreSQL 19, Prisma 7.10.1, Node 24, modular monolith. Native PostgreSQL and Node, Docker for Redis only. No new packages, infrastructure, role passwords, APIs, or school data.

## Boundary and design

A school is the tenant boundary. The existing school registry is platform-owned, not a general school-owned business table. It remains inaccessible to the application roles (including SELECT); nothing changes in its ACL, fields, existing records or previous migrations. The infrastructure health probe and Redis/BullMQ are unchanged.

This checkpoint adds two **synthetic-only regression canaries** to exercise real database RLS and a tenant-scoped composite FK without exposing the registry or committing fictitious schools:

| Object | Purpose |
| --- | --- |
| schoolnest.current_school_id() | STABLE, SECURITY INVOKER SQL function, search_path restricted to pg_catalog; returns UUID only for canonical lowercase UUID context, NULL for absent/empty/malformed context |
| schoolnest.tenant_rls_probes | Parent canary, PK (school_id, probe_id), marker smallint 0–9 |
| schoolnest.tenant_rls_probe_items | Child canary, PK (school_id, item_id), composite FK (school_id, probe_id) -> parent, RESTRICT on update/delete; supporting index (school_id, probe_id) |

Both tables have ENABLE and FORCE ROW LEVEL SECURITY; each has exactly one role-specific FOR ALL policy with USING and WITH CHECK:
```sql
school_id = (SELECT schoolnest.current_school_id())
```
The uncorrelated subquery permits one context evaluation per statement instead of a per-row configuration lookup. No table owner policy exists, so FORCE applies even to the migrator owner. Superusers and BYPASSRLS roles can bypass RLS by design; never use them as runtime credentials. The function is invoker-only, not a privileged setter or security-definer escape hatch.

**Intentional environment difference:** only the authenticated test app receives SELECT/INSERT/UPDATE/DELETE on the two canaries and EXECUTE on the context function. PUBLIC, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN and development runtime access are denied. Development has the same structural policies and constraints, but the development app has no canary or function privileges. No grants whatsoever are made on the school registry or any future actual business table. These canaries are database regression infrastructure only and must never contain real school IDs, student data or business records. Their synthetic school IDs are deliberately not linked to the actual school registry: this allows test-app-only, rollback-only testing without committing fake schools or broadening real registry access. Future real school-owned tables must additionally FK school_id to schoolnest.schools and use tenant-scoped unique keys and FKs, with verified authorization and role-specific grants.

## Security boundary and connection reuse

The custom GUC schoolnest.school_id is a transaction-local **scope selector**, not proof of identity or membership. PostgreSQL runtime roles can set custom GUCs; RLS does not protect against a compromised runtime database credential or arbitrary SQL execution which can choose another tenant context. Authentication, authorization, server-side membership resolution, denied arbitrary SQL, and transaction-scoped Prisma access are required in Phase 01E-3 before actual data access. Never derive scope solely from an HTTP header, request body, Redis value or job payload. Never use a session-level SET or set_config(...,false); use set_config(...,true) on the same transaction/connection after verified authorization. Missing/invalid context returns NULL, so the equality predicate does not permit rows. Valid unrelated UUIDs reveal no rows. The verifier switches synthetic scopes only to prove isolation; real application transactions must have one authorized tenant.

## Migration & verification

20261231000100_tenant_rls_foundation is additive, guarded for the exact PostgreSQL 19 local test/dev database and migrator role. Original migration files are byte-for-byte unchanged. No seed or destructive DDL. The existing guarded db:migrate:dev command must reverify the test database (all three exact migration checksums, prior school master tests, RLS catalog, runtime ACLs and synthetic isolation) before applying dev. Do not use Prisma migrate dev/reset, db push, manually grant runtime access, or edit applied migrations.

The verifier checks catalog policy count and roles, USING/WITH CHECK expressions, enabled/forced RLS, owner forced enforcement, context function owner, security mode, search path and no PUBLIC access, composite primary and foreign keys and index. Test runtime runs positive/negative DML as the actual login in one transaction, with SAVEPOINTs for exact expected SQLSTATEs and unconditional ROLLBACK. No fixture commit path; a separate read-only transaction proves context reset after commit. Rollback cleanup is verified with each fixture's valid tenant context, not only an unscoped query. DEV verification is read-only except the migration's additive DDL; no synthetic writes and no grants to the dev app.

## Gate A — TEST only

Stop API and worker. Extract delta over accepted Phase 01E-1. Keep existing .env and Redis configs/credentials. PostgreSQL 19 must be running on configured port, not PostgreSQL 17.

```powershell
cd "D:\School SaaS\school-nest"
$env:TURBO_TELEMETRY_DISABLED = "1"
pnpm install --frozen-lockfile
pnpm check
pnpm infra:verify
```
Expect 53 automated tests (36 API, 6 queue, 4 worker, 7 infrastructure), zero failures, schema valid, 12 infrastructure checks. Prisma optional agent-skills prompt: select No.

Only after PASS:
```powershell
pnpm db:migrate:test
pnpm db:verify:test
```
Expected additional lines:
- PASS: test — RLS policies, FORCE owner enforcement, function and composite keys/FK/index
- PASS: test — synthetic RLS runtime privilege boundary
- PASS: test — missing and malformed tenant context denied
- PASS: test — tenant-scoped composite keys, cross-school FK and WITH CHECK enforced
- PASS: test — own CRUD allowed; foreign SELECT, UPDATE and DELETE isolated
- PASS: test — runtime cannot disable row-level enforcement
- PASS: test — rollback cleanup and same-connection context reset after commit/rollback
- PASS: Phase 01E-2 test database foundation

Prior school registry checks must also pass. Stop on error. Do not attempt dev until Gate A has been accepted. Never resolve failed migrations blindly.

## Gate B — DEV after Gate A acceptance

Back up schoolnest_dev if it contains records you need to retain. Apply and verify:
```powershell
pnpm db:migrate:dev
pnpm db:verify:dev
```
The guarded command reverifies test before dev deploy. Dev verifies catalog, FORCE, keys, no runtime canary/function access, existing runtime registry denial, the health probe and all migration hashes. No test data copied; synthetic DML only in test.

## Optional pgAdmin inspection (read-only, authorized migrator or administrator)

```sql
SELECT current_database(), current_user, version();
SELECT n.nspname AS schema_name, c.relname AS table_name,
       c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='schoolnest'
  AND c.relname IN ('tenant_rls_probes','tenant_rls_probe_items')
ORDER BY c.relname;

SELECT tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname='schoolnest'
  AND tablename IN ('tenant_rls_probes','tenant_rls_probe_items')
ORDER BY tablename;
```
Expected: two rows with both flags true and one tenant_scope policy per table, targeting only the matching app role. An owner SELECT count with FORCE and no policy is **not proof of physical absence**. The test verifier checks cleanup while scoped to each synthetic tenant.

## Gate C — regressions and Git/CI

Run pnpm check, pnpm infra:verify, pnpm redis:verify, pnpm queue:verify, pnpm audit. Start API and worker separately; confirm /health/live and /health/ready HTTP 200, database and Redis up, and pnpm queue:smoke:dev passes. Stop services. Review only phase delta, git diff --check, staged file list, ignored and untracked private credentials/configs, commit and push. GitHub Actions performs code and Redis tests; actual PostgreSQL 19 migration and RLS behavior are a mandatory local gate.

Next: Phase 01E-3 authenticated/authorized transaction scope foundation; no real school endpoints or business data before membership and RBAC checks. Production deployment, scale benchmarks, business-specific policies, and external security testing remain pending.
