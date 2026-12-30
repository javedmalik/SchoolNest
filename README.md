# School Nest — Phase 01B (Docker-free backend foundation)
Monorepo and local development environment | 29 December 2026

## Scope
Phase 00 PRD and architecture remain authoritative, with user-approved PostgreSQL 19 and Docker-free local development superseding the original PostgreSQL 17 Docker setup. Phase 00A brand assets will be integrated in Phase 01G. Node.js 24, pnpm 11.25.0, Turbo 2.11.17, TypeScript 5.9.3 and Express 5.3.0 remain pinned. No real school or child data.

## Windows prerequisites
- Node.js 24 LTS (latest patched 24.x), npm, Git, VS Code, PowerShell.
- Native PostgreSQL 19 on localhost:5432; pgAdmin 4 and psql available on PATH.
- Free API port 4000. Redis is deferred until Phase 01D.
- No Docker required.

Check:
```powershell
node -v
npm -v
git --version
psql --version
pnpm -v
```
Install pnpm if needed: `npm install -g pnpm@11.25.0`. If PowerShell blocks npm.ps1 or pnpm.ps1, use npm.cmd or pnpm.cmd rather than weakening execution policy.

## Database foundation (already configured and manually verified by the project owner)
| Database | Migration role | Runtime role |
| --- | --- | --- |
| schoolnest_dev | schoolnest_dev_migrator | schoolnest_dev_app |
| schoolnest_test | schoolnest_test_migrator | schoolnest_test_app |

Both databases share one local PostgreSQL 19 server; they are logically, not physically, isolated. Application schema: schoolnest. Migration roles own their own schema and may create objects; application roles may use the schema but cannot create objects. No role has superuser, CREATEDB, CREATEROLE, REPLICATION or BYPASSRLS. Each role has distinct SCRAM credentials. No business tables. Phase 01C adds a versioned infrastructure-only migration.

### Configure local verification
Create an ignored root .env only if absent:
```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```
If .env exists from the old foundation, preserve any needed settings and manually add the six new SCHOOLNEST_ keys from .env.example. Remove obsolete Docker-only keys if no longer used. Fill the four password values with your existing passwords from the database setup. Quote values containing spaces or # in the Node env-file format; for tricky quoting use the environment variables instead. Never paste passwords into shell history, chat, source or CI. Keep .env local and ignored; do not overwrite an existing secret file.

```powershell
$env:TURBO_TELEMETRY_DISABLED = "1"
pnpm install --frozen-lockfile
pnpm check
pnpm infra:verify
# Then complete the Phase 01C database steps in docs/PHASE_01C.md before running pnpm dev.
```
The verifier is read-only, accepts only loopback hosts, verifies server major 19, database identity, schema rights, role flags, positive and negative logins for each of the four roles, and does not print passwords. It requires recognizable English PostgreSQL rejection messages; if a localized server does not match, it fails closed, and manual verification is required. No production credentials or network hosts are accepted. No Redis verification yet.

From another PowerShell:
```powershell
Invoke-RestMethod http://127.0.0.1:4000/health/live
```
Expected: status ok, service school-nest-api, check liveness. Phase 01C adds database readiness; see docs/PHASE_01C.md. Stop the API with Ctrl+C. Leave the Windows PostgreSQL service untouched.

## GitHub
Repository chosen by owner: https://github.com/javedmalik/SchoolNest.git.
Review changed files and verify .env is ignored before committing. Do not force-push. If your existing repository already contains other work, merge the changed files only. The CI workflow checks code, API tests and isolated verifier tests; it does not connect to developer PostgreSQL, use database secrets or run Docker. Real database integration is currently a mandatory local test gate. A Docker-free disposable PostgreSQL 19 CI database remains pending; CI performs code generation, schema validation and isolated tests.

## Acceptance
- [ ] Frozen install and pnpm check pass on Windows.
- [ ] pnpm infra:verify reports 12 checks PASS (four roles, three checks each).
- [ ] GET /health/live returns 200.
- [ ] .env remains ignored; CI passes on the selected repository.
- [ ] No Docker scripts/services, no real data, no paid services.

Phase 01B introduces modular Express configuration, validation, Pino logging, Helmet, CORS, request IDs, versioned envelopes and HTTP-only readiness. See docs/PHASE_01B.md for the historical contract and docs/PHASE_01C.md for current instructions. The API .env now also requires its own runtime-role password; the root .env remains for the local verifier and migrations. Phase 01C introduces Prisma 7.10.1, guarded versioned migrations and live local verification. No shadow DB is required for migrate deploy; migrate dev remains prohibited until a separately scoped shadow DB is approved. Redis/BullMQ remain Phase 01D. PostGIS and pgvector installation/compatibility with PostgreSQL 19 on Windows is pending. Tenant-level RLS and permission policies remain future gates.
