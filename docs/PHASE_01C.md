# Phase 01C — Prisma ORM and PostgreSQL 19 foundation

Status: implementation ready for local acceptance, not yet approved for production.
Prerequisite: Phase 01B accepted, PostgreSQL 19 native Windows installation, four distinct roles and passwords, both schoolnest schemas present.

## Design decisions and compatibility gate

- Preserve Node 24, Express, TypeScript, pnpm, Turbo, modular monolith, shared schema multi-tenancy strategy and Docker-free development.
- Pin Prisma CLI/client/pg adapter 7.10.1 and pg 8.23.1. Prisma 8.0.1 became GA on 25 Dec 2026; v7 remains supported for fixes for 18 months. Choose the established v7 migration/client workflow for this solo-developer checkpoint. Reassess v8 before production, especially for vector and spatial extensions.
- Prisma v7's explicit database support matrix lists PostgreSQL through 18, not 19. Do not mistake PostgreSQL 19 availability for certified ORM compatibility. PostgreSQL 19 remains the owner's selected version. Require actual migrate deploy, migrate status, typed query and permission checks on the existing local test DB before development DB migration; stop on incompatibility rather than silently downgrade.
- References: https://www.prisma.io/docs/orm/v7/reference/supported-databases ; https://www.prisma.io/changelog/2026-12-25 ; https://www.prisma.io/docs/orm/release-status
- Keep schema/migrations in apps/api/prisma; Prisma runtime implementation in apps/api/src/infrastructure/database. Shared database package remains reserved until worker integration needs it. Generated TS is not committed; regenerate from pinned dependencies. No managed Prisma DB or extra paid service.
- One pool per API process, max 5 connections, 2s connect/server statement timeout, 3s client query timeout, 30s idle timeout. Readiness coalesces concurrent probes and caches result for 2s; DB outage/recovery visibility may lag. These are provisional defaults, not a load-test result.
- Runtime only local development/test. Production startup intentionally fails closed until deployment, TLS, secret management, pool sizing and restore drills are approved. Redis/BullMQ, pgvector, PostGIS, RLS and tenant/business schema deferred. No real school data.
- No shadow database needed for reviewed SQL + migrate deploy. Never use migrate dev, db push, migrate reset or ad hoc DDL against either existing database. Future development-time shadow DB requires separate disposable DB and role, no CREATEDB for current app/migrator accounts.
- The only migration creates schoolnest.database_foundation (one synthetic global row, id=1, version=1), and Prisma creates _prisma_migrations; app role can SELECT foundation only, never access migration history. No public grants. No new tenant tables. Migration guarded by role, DB and server major. No seeds with users or school data.
- CI stays secret-free and Docker-free; it runs generate/validate/build/lint/unit tests but not live PG19 integration. Native disposable CI DB is a pending follow-up, not claimed as verified. Local test DB is the mandatory migration gate.

## 1. Apply only the ZIP delta

Stop pnpm dev using Ctrl+C. Start PowerShell in your existing repo, merge the archive contents with the same relative paths (overwrite only included files). Do not replace the whole repository. Keep the existing root .env and .git directory unchanged. No files need deleting.

```powershell
cd "D:\School SaaS\school-nest"
$env:TURBO_TELEMETRY_DISABLED = "1"
pnpm install --frozen-lockfile
pnpm check
pnpm infra:verify
```

Prisma's two expected build scripts are narrowly permitted in pnpm-workspace.yaml; the minimum-release-age supply chain policy remains. Dependency audit: use pnpm audit; stop on high/critical findings. Do not disable security checks.

## 2. Test database first (mandatory)

Your root .env from 01A already contains four distinct passwords; no new values required. Never share them. Use commands sequentially, stopping if an exit code is not 0.

```powershell
pnpm db:migrate:test
pnpm db:verify:test
```

This uses the test migrator, checks role/server/schema identities and applies the versioned SQL. Prisma status and a typed query use the existing test DB; runtime checks are only SELECT and privilege probes, including an expected SQLSTATE 42501 denial on migration history. Verification compares the exact applied migration checksum. No data is copied from test to dev. Re-running deploy should be a no-op. If anything fails, do not run dev migration. Do not resolve, reset or edit applied migrations to conceal a failure. Save the redacted error and investigate.

## 3. Development database only after test passes

```powershell
pnpm db:migrate:dev
pnpm db:verify:dev
pnpm infra:verify
```

The dev migration command itself re-verifies the test migration and permissions before invoking the dev migrator. Both databases are local; a migration is never applied using a runtime account. Dev/test schemas are separate even though they share one PostgreSQL server. The migration baseline is intended only for the previously empty schema; unexpected existing objects cause failure. SQL files must use LF so checksums remain identical on Windows and Linux.

## 4. API runtime setup

Keep the existing apps/api/.env if one exists. If missing:

```powershell
if (-not (Test-Path .\apps\api\.env)) { Copy-Item .\apps\api\.env.example .\apps\api\.env }
notepad .\apps\api\.env
```

Add/update these keys in the editor (do not copy the whole root env):

```dotenv
NODE_ENV=development
SCHOOLNEST_DB_HOST=localhost
SCHOOLNEST_DB_PORT=5432
SCHOOLNEST_DB_PASSWORD=
```

Set SCHOOLNEST_DB_PASSWORD to the exact existing SCHOOLNEST_DEV_APP_PASSWORD from your root .env, using Node dotenv quoting if necessary. The API derives the fixed DB and user from NODE_ENV; development uses schoolnest_dev_app, test uses schoolnest_test_app and must explicitly receive the test password. No connection URL or migration password in API env. The app will not start on missing password or nonlocal host; with wrong password it can listen for liveness but readiness is 503. No secrets in command-line arguments, URLs/logs, Git or chat (the migration URL exists only in the CLI child environment).

```powershell
pnpm dev
```

Open in a second terminal:
```powershell
Invoke-RestMethod http://127.0.0.1:4000/health/live
Invoke-RestMethod http://127.0.0.1:4000/health/ready | ConvertTo-Json -Depth 5
Invoke-RestMethod http://127.0.0.1:4000/api/v1/health/ready | ConvertTo-Json -Depth 5
```

Expected legacy readiness:
```json
{"status":"ready","service":"school-nest-api","check":"readiness","scope":"http_database","dependencies":{"database":"up","redis":"not_configured"}}
```
Versioned readiness wraps the same data with success and requestId. Liveness unchanged. A failed database probe returns legacy HTTP 503 with database down and v1 HTTP 503 with safe SERVICE_UNAVAILABLE. No DB name or connection error in either response. OpenAPI current contract: docs/openapi/phase-01c.openapi.json.

## 5. Outage simulation without stopping shared PostgreSQL

Use a separate API process and a known unused local port for its DB connection, e.g. confirm 65432 is unused. Do not change root .env, do not stop the shared PostgreSQL service. Stop the normal API first. In a PowerShell window temporarily set the DB port:
```powershell
$env:SCHOOLNEST_DB_PORT = "65432"
pnpm dev
```
From a separate window:
```powershell
curl.exe -i http://127.0.0.1:4000/health/live
curl.exe -i http://127.0.0.1:4000/health/ready
curl.exe -i http://127.0.0.1:4000/api/v1/health/ready
```
Expect 200, 503, 503. Stop API and remove temporary override in the same window:
```powershell
Remove-Item Env:SCHOOLNEST_DB_PORT
pnpm dev
```
Confirm ready returns 200 again. Ctrl+C should allow graceful database disconnect. This tests unreachable/recovered configuration, not a full live database failover.

## 6. Local acceptance checklist (all required before 01D)
1. Frozen installation, no unexpected build approvals.
2. pnpm check (25 API tests and 7 infra tests; Prisma generate and validate).
3. pnpm infra:verify: all 12 checks pass.
4. Test migration and verification PASS, including typed query.
5. Test migration rerun succeeds without pending migrations (no-op).
6. Dev migration re-verifies test, then deploys; dev verify PASS.
7. Infra verify still passes after migrations; API identities remain isolated.
8. API liveness HTTP 200, legacy and v1 readiness HTTP 200 with database up.
9. Unreachable database: liveness remains 200, both readiness endpoints 503.
10. Recovery after removing simulated outage, readiness 200, graceful shutdown.
11. Audit no high/critical findings; review Git diff, .env files ignored, generated files ignored.
12. Commit and push only reviewed changes; CI foundation checks pass.

```powershell
git status --short
git check-ignore .env apps/api/.env apps/api/src/generated/prisma/client.ts
git ls-files -- .env apps/api/.env
```

Both env files should be ignored, and git ls-files should print nothing. Inspect changes before commit; never add secrets. After review:
```powershell
git add -A
git diff --cached --stat
git commit -m "feat: add Prisma PostgreSQL database foundation"
git push origin main
```

Next: Phase 01D Redis/BullMQ only after local 01C acceptance. Tenant RLS, tenant-scoped keys, authenticated request context, transactional outbox and offline sync remain later gates.
