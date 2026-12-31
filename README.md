# School Nest — Phase 01F-2B (native backend, Docker Redis)
Monorepo and local development environment | 31 December 2026

## Scope
Phase 00 PRD and architecture remain authoritative, with user-approved PostgreSQL 19 and native PostgreSQL/Node development superseding the original PostgreSQL 17 Docker setup; the owner subsequently selected Docker for Redis only. Phase 00A brand assets will be integrated in Phase 01G. Node.js 24, pnpm 11.25.0, Turbo 2.11.17, TypeScript 5.9.3 and Express 5.3.0 remain pinned. No real school or child data.

## Windows prerequisites
- Node.js 24 LTS (latest patched 24.x; minimum 24.7.0 for native Argon2id), npm, Git, VS Code, PowerShell.
- Native PostgreSQL 19 on localhost:5432; pgAdmin 4 and psql available on PATH.
- Free API port 4000. Redis is introduced in Phase 01D; see docs/PHASE_01D.md.
- Docker Desktop (local Linux containers) for Redis only; no PostgreSQL or API container.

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

Both databases share one local PostgreSQL 19 server; they are logically, not physically, isolated. Application schema: schoolnest. Migration roles own their own schema and may create objects; application roles may use the schema but cannot create objects. No role has superuser, CREATEDB, CREATEROLE, REPLICATION or BYPASSRLS. Each role has distinct SCRAM credentials. Phase 01C adds a versioned infrastructure-only migration. Phase 01E-1 adds the school tenant registry, with no runtime access and no seed records; see docs/PHASE_01E_1.md. Phase 01E-2 adds synthetic-only RLS canaries, FORCE RLS, tenant-scoped composite keys and a guarded context reader; see docs/PHASE_01E_2.md for the mandatory test-first gate. Actual school registry access remains denied, and the synthetic test app privileges are not granted to development.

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
# Then complete the Phase 01C database steps in docs/PHASE_01C.md and Phase 01D Redis setup before running pnpm dev.
```
The verifier is read-only, accepts only loopback hosts, verifies server major 19, database identity, schema rights, role flags, positive and negative logins for each of the four roles, and does not print passwords. It requires recognizable English PostgreSQL rejection messages; if a localized server does not match, it fails closed, and manual verification is required. No production credentials or network hosts are accepted. Redis verification is separate in Phase 01D.

From another PowerShell:
```powershell
Invoke-RestMethod http://127.0.0.1:4000/health/live
```
Expected: status ok, service school-nest-api, check liveness. Phase 01D requires PostgreSQL and Redis readiness; see docs/PHASE_01D.md. Stop the API with Ctrl+C. Leave the Windows PostgreSQL service untouched.

## GitHub
Repository chosen by owner: https://github.com/javedmalik/SchoolNest.git.
Review changed files and verify .env is ignored before committing. Do not force-push. If your existing repository already contains other work, merge the changed files only. The CI workflow checks code, API tests and isolated verifier tests; it does not connect to developer PostgreSQL, use database secrets or run Docker. Real database integration is currently a mandatory local test gate. A Docker-free disposable PostgreSQL 19 CI database remains pending; CI performs code generation, schema validation, isolated tests and native disposable Redis integration.

## Acceptance
- [ ] Frozen install and pnpm check pass on Windows.
- [ ] pnpm infra:verify reports 12 checks PASS (four roles, three checks each).
- [ ] GET /health/live returns 200.
- [ ] .env remains ignored; CI passes on the selected repository.
- [ ] No Docker scripts/services, no real data, no paid services.

Phase 01B introduces modular Express configuration, validation, Pino logging, Helmet, CORS, request IDs, versioned envelopes and HTTP-only readiness. See docs/PHASE_01B.md for the historical contract and docs/PHASE_01D.md for current instructions. The API .env now also requires its own runtime-role password; the root .env remains for the local verifier and migrations. Phase 01C introduces Prisma 7.10.1, guarded versioned migrations and live local verification. No shadow DB is required for migrate deploy; migrate dev remains prohibited until a separately scoped shadow DB is approved. Phase 01D adds Redis/BullMQ and a separate worker. PostGIS and pgvector installation/compatibility with PostgreSQL 19 on Windows is pending. Tenant RLS canaries are established; real identity, membership, domain permissions and tenant-owned business tables remain future gates.

## Phase 01D
Use docs/PHASE_01D_DOCKER.md for the selected local Docker Redis setup, private app-specific credentials, test-first Redis/BullMQ verification, worker startup, and outage recovery. Redis ports 6381/6382 avoid existing port 6379. No PostgreSQL migration in this phase.

**Phase 01D local infrastructure update (Docker selected by owner):** Redis only runs in Docker Compose; all PostgreSQL and Node processes remain native. Follow docs/PHASE_01D_DOCKER.md instead of the WSL Redis installation section. Native Redis CI remains unchanged.

## Phase 01E-3
See [docs/PHASE_01E_3.md](docs/PHASE_01E_3.md) for the Express request boundary and transaction-local Prisma tenant context. No schema changes, real identity provider, new runtime grants or public tenant endpoints. Run `pnpm db:verify:test` first; only after it passes, run the read-only `pnpm db:verify:dev`.

## Phase 01F-1
See [docs/PHASE_01F_1.md](docs/PHASE_01F_1.md) for the global user, login-identity and multi-school membership database foundation. New migration must be applied and verified on schoolnest_test first. No auth endpoints, password/token/OTP, RBAC, runtime grants, new dependencies or Docker changes. Development migration remains gated by test verification and owner approval.

## Phase 01F-2A
Owner approved School Nest-managed authentication and Argon2id (64 MiB, 3 passes, p=1, subject to benchmarking). See [docs/PHASE_01F_2A.md](docs/PHASE_01F_2A.md). One optional global password credential per user, closed owner-only in test and dev. No hashing service, active authentication, secrets, runtime grants or real credentials in this checkpoint. Apply the new migration to schoolnest_test and verify first; development migration requires test acceptance.

## Phase 01F-2B
See [docs/PHASE_01F_2B.md](docs/PHASE_01F_2B.md). Built-in asynchronous Node.js Argon2id, approved 64 MiB / 3 passes / p=1, bounded to two concurrent operations per process. No new dependency, no new migration, no credentials or public login paths. Run pnpm check, pnpm auth:benchmark, pnpm infra:verify and pnpm db:verify:test. Only after test acceptance run pnpm db:verify:dev (read-only).

### Phase 01F consolidated auth candidate
See [Phase 01F consolidated setup and verification](docs/PHASE_01F_CONSOLIDATED.md). This update is test-only: provision the restricted auth login, configure ignored test secrets, migrate schoolnest_test first, run the integration command, then request approval for any dev migration. Do not enable live authentication until provider and security gates are complete.
