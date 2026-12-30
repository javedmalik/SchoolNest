# Phase 01B — Express API foundation

## Approved baseline
Phase 01A Docker-free foundation accepted by owner: PostgreSQL 19, four distinct roles with two logical databases, all twelve live checks PASS, clean Git and .env untracked. User's approved architecture and UI design decisions unchanged.

## Apply
Merge the update archive into the existing repository root, preserving .env, database credentials, user changes and verified Phase 01A infrastructure. Replace pnpm-lock.yaml together with both package.json files. No database scripts, database objects, Docker, or cloud deployments.

```powershell
$env:TURBO_TELEMETRY_DISABLED = "1"
pnpm install --frozen-lockfile
pnpm check
pnpm infra:verify
pnpm dev
```

For application overrides only, optionally copy apps/api/.env.example to apps/api/.env. Root .env remains for the database verifier and is **not loaded by API startup**. Keep both .env files ignored. Do not paste development/test migration credentials into apps/api/.env. For production, supply approved variables directly in the runtime environment (start script does not load a local .env).
API dev task accepts PORT, HOST, NODE_ENV, API_LOG_LEVEL, API_JSON_LIMIT_BYTES and API_CORS_ORIGINS. Existing shell environment takes precedence over local file. Default bind is loopback, 4000. Only localhost or IP literal bind values allowed. Production CORS origins must be exact HTTPS origins; default empty. Development default localhost/127.0.0.1:3000. CORS has no credentialed mode yet; CORS is not authentication.

## Architecture
app.ts composes middleware and routers; server.ts owns config, listener, timeouts and graceful shutdown. config/env.ts uses Zod and errors name keys only. common/errors, responses, middleware and validation are shared server-only concerns. infrastructure/logging has Pino JSON logging. modules/health contains health service and routes; routes/v1 is the public versioned entry point. Future domains add controller/service/policy/repository boundaries when business logic needs them; no artificial placeholder repository or business tables. Node's built-in test runner retained. New pinned direct dependencies: Zod 4.6.7, Pino 10.4.0, Helmet 9.0.0, cors 2.8.6 plus @types/cors 2.8.19.

## Contract and security
- GET /health/live exact original response and legacy unknown route exact 404 body remain unchanged.
- GET /health/ready returns raw HTTP readiness data; 503 when draining.
- GET /api/v1/health/live and /api/v1/health/ready return {success:true,data,meta:{requestId}}. Query parameters rejected on versioned health routes.
- Standard versioned errors: {success:false,error:{code,message,details?},meta:{requestId}}. Server-generated UUID in X-Request-Id; never trust externally supplied ID.
- HTTP readiness only: explicit database/redis not_configured, not a deployment readiness certificate. No database calls at this phase. Use /health/live for process liveness. Integration readiness follows 01C/01D.
- Helmet, disabled X-Powered-By and ETags, no-store responses, strict allowlist CORS, no trust proxy, bounded JSON with compressed body rejection, HTTP timeout limits. No production reverse proxy/TLS rules decided here. Production HSTS defaults; local HSTS disabled.
- Logs include request ID, method, status, duration and aborted flag; do not log raw URLs, query, tokens, bodies, headers, stack traces or user/IP identifiers. Pino redaction is defense in depth. No external log transport or telemetry service added.
- Zod validation helper returns typed output; errors expose bounded issue codes only, never raw inputs. Unknown exceptions are masked. No authentication, CSRF, RBAC, RLS, Redis-backed rate limiting, multipart upload or business APIs yet. They require their respective feature gates. Do not expose this scaffold to production users.
- docs/openapi/phase-01b.openapi.json is the draft versioned health contract, not a generated client or hosted Swagger UI. Shared feature DTO contracts follow with business modules.

## Acceptance
- Frozen lockfile metadata and minimum release age pass; no overrides or policy relaxation.
- Build, lint and strict typecheck; original 2 API regressions and 18 new API tests; 7 existing verifier tests retained.
- On Windows, pnpm check, pnpm infra:verify (12 live role checks) and API endpoint smoke tests; confirm .env untracked, commit/push and CI.
- Separate later gates for Prisma migration credentials and shadow database, PostGIS/pgvector, Redis/BullMQ and tenant authorization.

## Manual endpoint tests
```powershell
Invoke-RestMethod http://localhost:4000/health/live
Invoke-RestMethod http://localhost:4000/health/ready
Invoke-RestMethod http://localhost:4000/api/v1/health/live | ConvertTo-Json -Depth 6
Invoke-RestMethod http://localhost:4000/api/v1/health/ready | ConvertTo-Json -Depth 6
curl.exe -i http://localhost:4000/api/v1/missing
curl.exe -i -H "Origin: https://unapproved.invalid" http://localhost:4000/api/v1/health/live
curl.exe -i "http://localhost:4000/api/v1/health/live?unexpected=1"
```
Expected 200 for the four health endpoints; versioned 404 NOT_FOUND, 403 CORS_ORIGIN_DENIED, and 400 VALIDATION_ERROR respectively. For server readiness data, dependencies are not_configured as intended.

## Verification record (29 December 2026)
- Frozen lockfile install PASS; 24-hour minimum release age policy unchanged, no exclusions.
- Fresh direct ESLint, strict TypeScript no-emit and compilation PASS.
- Node test runner: 20 API tests PASS (2 original, 18 new); 7 original infrastructure verifier unit tests PASS.
- Source TypeScript startup at 127.0.0.1:4000, versioned HTTP health smoke checks and SIGTERM graceful shutdown (exit 0) PASS in the build environment.
- Registry audit reported zero known vulnerabilities (198 dependencies in the audit response, including development/optional); not a security certification.
- Real Windows application and PostgreSQL checks, GitHub CI and commit/push remain user-side. No live database writes, no GitHub remote changes. Direct local commands were used instead of rerunning Turbo here.
