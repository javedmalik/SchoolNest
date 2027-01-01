# School Nest — Phase 01G-1: Next.js frontend and design foundation

## Scope
Base: accepted Phase 01F database, auth and authorization foundation. This ZIP
changes only frontend/shared design and root workspace configuration. Existing
PostgreSQL 19, Prisma, Express, Redis, BullMQ, worker, RLS, migration, auth and
provider configuration are unchanged. No database migration, seed, role grant,
environment file or external provider is required for this phase.

Approved: PreSkool Community kit visual reference, blue #3D5EE1, secondary #6FCCD8,
Plus Jakarta Sans, compact 12px web body, mobile 14 units, 252px/72px sidebar
tokens. The editable user-supplied kit was inspected and the user confirmed free
use. Licence terms have not independently been verified; no original kit images,
logos or font binaries are shipped. School Nest brand mark on the preview is a
temporary Tabler school icon. The final approved brand artwork is a separate gate.

Proposed: local Next.js port 3000 bound to 127.0.0.1. Next App Router, React, Tailwind
CSS v4, local Fontsource variable font (OFL), Tabler React icons, shared CSS
tokens and lightweight local UI primitives. No external font requests; no extra
chart or table libraries for synthetic preview. Full shadcn/ui component
integration, TanStack Query/Table, real charts and responsive collapsible
application shell are deferred until needed. The preview is not a finished
reproduction of every Figma frame. Dark-mode implementation is pending; light
semantic tokens are centralised. Web mobile breakpoint uses 14px body and
larger controls; native Expo support remains pending.

## Windows — install and run
1. Open PowerShell at your existing repository. Ensure Phase 01F was accepted,
   and inspect Git status. Do not reset your branch or overwrite any other work.
   Stop any old web process on port 3000.
   ```powershell
   cd "D:\School SaaS\school-nest"
   git status
   node -v
   pnpm -v
   ```
2. Extract the update ZIP to the repository root, merging only its listed files.
   If any root configuration has diverged from Phase 01F, review/merge manually.
   Do not extract into a nested folder. Keep every existing .env file.
3. Install with the existing supply-chain policy and frozen lockfile.
   ```powershell
   $env:TURBO_TELEMETRY_DISABLED = "1"
   $env:NEXT_TELEMETRY_DISABLED = "1"
   pnpm install --frozen-lockfile
   pnpm check:web
   pnpm check
   ```
4. Start the frontend (no PostgreSQL, Redis or API required for the preview):
   ```powershell
   pnpm dev:web
   ```
   Open http://127.0.0.1:3000. Inspect the dashboard, filter synthetic admissions
   by name/class/admission ID and status, reset filters and resize to mobile.
   Stop with Ctrl+C. Existing `pnpm dev` still starts the API only.
5. Optional production-mode local preview (not production deployment):
   ```powershell
   pnpm --filter @school-nest/web build
   pnpm --filter @school-nest/web start
   ```
   In another terminal:
   ```powershell
   curl.exe -I --noproxy "*" http://127.0.0.1:3000
   ```
   Expect HTTP 200, X-Content-Type-Options: nosniff, X-Frame-Options: DENY,
   Referrer-Policy: no-referrer and X-Robots-Tag: noindex, nofollow.
6. Re-run the already accepted infrastructure verification (read-only/test-only
   as appropriate) if the respective local PostgreSQL/Redis services are up.
   Do not migrate either database for Phase 01G-1.
   ```powershell
   pnpm infra:verify
   pnpm db:verify:test
   pnpm db:verify:dev
   pnpm redis:verify
   pnpm queue:verify
   ```
   Run `pnpm auth:verify:test` only with the already configured isolated test
   auth role and synthetic delivery. No real identities or school records.
7. Review Git status/diff and CI before committing:
   ```powershell
   git status --short
   git diff --stat
   git diff -- package.json turbo.json pnpm-lock.yaml eslint.config.mjs .gitignore
   git check-ignore .env .env.auth-test apps/api/.env apps/worker/.env
   git add -- package.json turbo.json pnpm-lock.yaml eslint.config.mjs .gitignore apps/web packages/design-tokens docs/PHASE_01G_1.md
   git diff --cached --stat
   git diff --cached --check
   git commit -m "feat: add Phase 01G-1 web design foundation"
   git push origin main
   ```
   If different branch, follow current branch workflow. Inspect the staged files
   first. Existing foundation CI runs pnpm check, so it includes web tests/build.

## Acceptance (owner executes on Windows)
1. Frozen install (no policy bypass).
2. Frontend lint/typecheck/build/test PASS.
3. Existing full pnpm check PASS.
4. Preview starts on 127.0.0.1:3000, loads HTTP 200.
5. Original primary/secondary/semantic palette shown; locally loaded Plus Jakarta Sans.
6. Desktop compact typography, readable mobile layout at 360px/390px/768px;
   the admissions table has its own horizontal scroll region.
7. Search by name, admission ID or class works, status filter works, reset and
   empty results work; keyboard focus and skip link visible.
8. Browser console no unexpected errors; initial font/assets served locally.
9. No API/network requests to PostgreSQL, Redis, external fonts or auth provider;
   no real data or persisted credentials.
10. Production-mode local preview headers correct. Full production CSP and
    authentication security are future acceptance gates, not claimed here.
11. Existing PostgreSQL/Redis regression checks PASS, no migration/schema change.
12. Git diff only expected files, all secrets ignored and GitHub Actions PASS.

Do not treat this preview as a protected admin dashboard. It deliberately uses
public synthetic records, no authentication, no session storage, no API
integration. Phase 01G-2 will extend the application shell; secure auth and
tenant integration will follow after confirming the backend's test-only
constraints. Never deploy this preview as a live school portal.

## Packager verification
- Frozen pnpm install succeeded under the existing age policy.
- Full `pnpm check`: 16 Turbo tasks and 99 Node tests passed (78 API, 6 queue,
  4 worker, 7 infra simulations, 4 web). Prisma schema validation passed.
- Next production build and loopback HTTP 200 smoke test passed; compiled CSS
  contains the approved palette and local Plus Jakarta Sans WOFF2 files.
- Browser executable missing in the build environment: visual, keyboard,
  responsive and interactive browser checks are explicitly pending on Windows.
- No live PostgreSQL/Redis/auth integration regression, GitHub push or CI run
  was performed in this environment. These remain owner acceptance gates.
- Lockfile adds frontend packages; pnpm recalculated optional peer contexts for
  existing Prisma/React dependencies without changing existing package versions.
  Existing API/worker package manifests and source are not edited.
- Registry audit reported zero advisories at verification time; this does not
  replace ongoing dependency review or production security validation.
