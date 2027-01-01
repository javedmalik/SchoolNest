# Phase 01G-1S — Monorepo security and application boundaries

Applies after accepted Phase 01G-1. No new dependencies, lockfile changes, API,
worker, Prisma migrations, database credentials, or authentication changes.
No dashboard layout redesign. Local preview remains synthetic and unconnected.

## Install and verify (Windows PowerShell)
1. Stop Next.js using Ctrl+C before merging or building. Confirm current branch
   and inspect `git status`. Extract ZIP at the project root, preserving all
   existing ignored environment files and user changes.
2. From `D:\School SaaS\school-nest`:
   ```powershell
   $env:TURBO_TELEMETRY_DISABLED = "1"
   $env:NEXT_TELEMETRY_DISABLED = "1"
   pnpm install --frozen-lockfile
   pnpm security:verify
   pnpm security:test
   pnpm check
   ```
   The last command includes security checks, existing regression, a fresh
   uncached web build and the public-artifact scan. Expected 110 tests (99
   existing + 11 security tests), 16 Turbo tasks, Prisma validation and bundle
   scan pass. `pnpm check:web` also runs the security gates and uncached web
   build/test. `pnpm security:bundle` requires a completed production build.
3. Run `pnpm dev:web` and visit http://127.0.0.1:3000. Confirm the existing
   screenshot design, synthetic data, font, table search and reset still work.
   Stop the dev server before subsequent checks.
4. Existing PostgreSQL/Redis acceptance can be repeated independently:
   ```powershell
   pnpm infra:verify
   pnpm db:verify:test
   pnpm db:verify:dev
   pnpm redis:verify
   pnpm queue:verify
   ```
   No migrations. Run isolated auth test only with previously approved setup.
5. Inspect Git changes and secret exclusion before committing.
   ```powershell
   git status --short
   git diff --stat
   git check-ignore .env .env.auth-test apps/api/.env apps/worker/.env
   git add -- package.json turbo.json eslint.config.mjs .github/workflows/foundation.yml apps/web/package.json apps/web/scripts/isolated-next.mjs apps/web/src/app/globals.css scripts/frontend-policy.mjs scripts/verify-boundaries.mjs scripts/verify-web-bundle.mjs scripts/security.test.mjs docs/PHASE_01G_1S.md
   pnpm security:verify
   git diff --cached --check
   git diff --cached --stat
   git commit -m "feat: harden Phase 01G frontend boundaries"
   git push origin main
   ```
   Only push the appropriate current branch; verify GitHub Actions passes.
   Do not commit credentials or generated artifacts.

## Controls
- Frontend dependency allowlist, pinned manifest versions, source import/export
  AST analysis including literal require/import, relative boundary checks,
  shared CSS export restriction, CSS import and Tailwind source checks.
  Future Expo, contracts, UI packages must receive explicit policy updates
  when introduced. ESLint restricted imports supplement this check.
- Source check applies to frontend/public shared workspace application source,
  excluding test/tooling and generated dependencies. Trusted build configs and
  scripts require code review. It is not a complete JS sandbox or a general
  malicious dependency detector. It does not resolve all aliases or obfuscation.
- Next.js dev/build/start run using reviewed child-process OS environment
  allowlist (Windows-compatible). No app dotenv file is accepted by the preview;
  existing backend/root env files remain ignored and untouched. If a previous
  instruction led you to create a web .env.local, securely move it outside the
  project (do not paste or delete needed secrets). This phase has no web API
  variables; approved public config will be introduced with auth integration.
  Use the package scripts, not direct Next.js CLI commands.
- Turbo dev environment permissions split by app, worker not passed database
  passwords. Web build/test cache disabled; no remote cache setup in this phase.
  Tailwind scans only web source, not backend or credential files.
- Candidate Git working-copy and staged-index paths screened for private filenames
  and high-confidence credential shapes. Example credential values must be blank.
  No values printed; not a historical Git scan or comprehensive secret detector.
  If a real secret ever entered Git, immediately rotate it and handle history
  cleanup separately. Do not bypass checks to push.
- Public static JS/CSS/maps and prerendered web HTML/RSC checked for known
  backend markers and credential shapes. This is supplementary scanning, not
  a proof of secret absence. Future dynamic responses and API require tests.
- Existing CI invokes `pnpm check`; checkout does not persist credentials.

## Verification and acceptance
1. pnpm frozen installation PASS.
2. Source/package and candidate Git-file scan PASS.
3. 11 security tests PASS.
4. Complete 110 automated tests, 16 Turbo tasks and Prisma validation PASS.
5. Public production artifact scan PASS.
6. Old PreSkool preview still renders, local font and search work.
7. Backend/root env files remain ignored; web preview has no local dotenv files.
8. API, worker and web can start separately using normal scripts.
9. Existing PostgreSQL and Redis regression PASS.
10. GitHub Actions PASS.
11. No migrations, no dependency additions, no backend source changes.
12. No real student data or live auth in preview.

Production-only gates remain: independent least-privilege deployment, CSP,
secure session/cookie/CSRF policy, live authorization, tenant integration,
external VAPT, secret-manager and provider configuration, repository access
controls and comprehensive secret scanning. CI changes are supplied, not pushed.
