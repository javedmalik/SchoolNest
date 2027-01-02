# School Nest Phase 02 — SaaS and School Administration
**Baseline:** commit fce4175 (Phase 01 local acceptance and CI passed). This is an additive local-development implementation, not production activation. All persisted records must be synthetic in schoolnest_test. No database reset, no prior migration edit, no dependencies or lockfile changes, no changes to mobile.

## Scope and status
| Checkpoint | Delivered in this package | External / later gate |
|---|---|---|
| 02A-1 | Separate platform permission grants, function-only ACL, live session/credential/MFA checks, platform audit | Native PostgreSQL 19 verification, independent security testing |
| 02A-2 | Interactive persistent synthetic platform admin and member provisioning, Argon2id, confirmed TOTP, same gateway and revocation infrastructure | Real identity proof, external invitations, prod account lifecycle/recovery |
| 02A-3 | Actual database counts, directory, platform grant controls | Production BFF, accessibility and browser acceptance |
| 02B | Create tenant, choose plan/slab/cycle, 30-day trial, activate/suspend/archive, versioned registry edit | real onboarding provider and contractual activation |
| 02C | Board, UDISE, address, brand color; branches with address | logo upload/private object storage and per-school visual application; school timezone currently Asia/Kolkata |
| 02D | 24 tier/slab combinations; editable monthly price in paise (initially unset); status, trial, annual/monthly configuration, effective module entitlements and overrides | approved prices, annual discount, payment gateway, GST invoices, automatic slab upgrade, enforcement in each future domain module |
| 02E | Invite existing verified synthetic identity, accept once, school member status; platform can invite/administer school administrators; no removal of last active administrator | provider-delivered invitations and unregistered-user proof, Excel imports and personnel records |
| 02F | Academic years, terms and validated date range within year | timetable and promotion workflows later |
| 02G | Classes, sections, subjects, branch and academic CRUD (archive, not destructive delete), composite scoped parent FK | subject/class/teacher mappings and scheduling later |
| 02H | Existing built-in roles; custom setup.read roles and assignment/revocation; no custom privilege escalation | broader custom permissions as each domain is developed |
| 02I | Onboarding checklist derived from stored setup; scoped audit | audit export/retention/append-only external sink, support access approvals |
| 02J | Actual tenant setup counts and subscription context; platform lifecycle counts | student/staff/fees dashboards when corresponding modules exist |

The PRD's example slabs (200,300,400,500,1000,2000,5000 and enterprise 10000) and Basic/Standard/Premium are retained. The trial uses Standard entitlements for 30 days. Active subscriptions use selected tier, with explicit module overrides; pending/suspended/archived school and paused/cancelled/expired trial have all effective entitlements disabled. The current entitlement calculation is a proposed initial catalog mapping and is not payment processing or domain enforcement. Prices remain NULL until approved. No charging, invoices, or payments are created here.

## 1. Apply to Windows
1. Stop all web/API/worker processes including the old Phase 01 interactive auth test API. Back up the database and repository; confirm main at fce4175 and clean.
2. Extract this archive into D:\School SaaS\school-nest, preserving directories. Only new/updated files. Do not replace your .env, .env.auth-test, or .env.redis-test.
3. Run `pnpm install --frozen-lockfile` (no new dependencies).
4. Start native PostgreSQL 19; Docker Desktop only for Redis. From repo root:
   ```powershell
   docker compose -f compose.redis.yaml up -d
   pnpm infra:verify
   pnpm redis:verify
   pnpm queue:verify
   pnpm check
   ```
5. Review the new migration in apps/api/prisma/migrations/20270101000100_administration/migration.sql. It is additive. Apply to **schoolnest_test only**:
   ```powershell
   pnpm db:migrate:test
   pnpm db:verify:test
   pnpm auth:verify:test
   pnpm admin:verify:test
   ```
   The last script checks catalog, ACLs, FORCE RLS and actual test role; exercises platform/MFA/duplicate/concurrency, trial/price/override, cross-school denials, invitation lifecycle, profile/branches/terms, staff status/custom grants, audit and suspension. Business fixture writes are in a rollback-only transaction; narrowly tagged identity/session fixtures are inserted for the test then removed in finally. Do not kill it mid-run. If interrupted, inspect only the synthetic verify-tag records. Never broad-delete or reset a database.
6. Do not migrate schoolnest_dev until every test and manual acceptance item passes. No production role or application route is enabled by the migration. The developer role has no runtime grants.

## 2. Create accounts (test only)
Use an interactive private PowerShell window, from repo root:
```powershell
pnpm admin:bootstrap:test
```
Type CREATE. Configure the generated TOTP secret in a local authenticator and enter the current six-digit code. This creates a synthetic administrator with a random email at example.invalid, Argon2id password and confirmed MFA. It survives restarts. Store generated details privately (no screenshots, logs, Git or email). Wait for the next TOTP code before sign-in.
For school administrator and teacher test identities, repeat:
```powershell
pnpm admin:member:test
```
Each invocation creates one distinct synthetic identity with **no** school membership until an invitation is accepted. A verified example.invalid identity is explicitly synthetic, not evidence of a real email address. Always use the generated addresses. Multiple platform admins can be provisioned by the trusted local migrator; the platform permission grant screen manages existing administrators. Self grant changes are denied; a grant manager cannot delegate permissions it does not possess. A user with revoked platform grants cannot perform corresponding administration calls. No browser-managed creation of platform admins. Do not use real identities or live data.

## 3. Run the application
Terminal 1 — persistent synthetic API (loopback 4100; uses existing auth-test credentials, test Redis 6382 and schoolnest_test):
```powershell
pnpm admin:serve:test
```
Terminal 2:
```powershell
pnpm dev:web
```
Open http://127.0.0.1:3000/sign-in (consistent host). Sign in with the provisioned platform email/password/TOTP. Then use **Administration and invitations** on /workspace, or http://127.0.0.1:3000/administration. Do not run the old pnpm auth:browser:test concurrently; it creates ephemeral Phase 01 credentials and deliberately does not enable Phase 02 administration. Production Next.js builds deliberately disable this gateway. Normal API 4000 remains unchanged.

## 4. Onboarding walkthrough
1. Platform → Create school, e.g. code phase02-demo-a, name Demo School A, region Delhi, Basic, S1, Monthly. Pending school with 30-day trial.
2. Open school: Activate, edit registry details, inspect effective entitlements and set a module override if needed.
3. Invite school administrator using the exact generated member email. An invitation is recorded, no real message is delivered. Log out.
4. Sign in as that member (password + MFA), select My invitations and Accept. Repeated or wrong-identity acceptance is rejected. Select the newly authorized school → School setup.
5. Save CBSE/synthetic profile and color. Create a branch and address. Create an academic year e.g. 2027–28 with 2027-04-01 to 2028-03-31, then Term 1 within that year. Create Class VIII, Section A referencing VIII, and Subject Mathematics. Edit with versions. Archive children before parents.
6. Create a teacher invitation for another provisioned member; sign in and accept. Teacher has no setup-management permission. As school admin, create a custom viewer role, assign to the teacher; verify read-only setup access (MFA required) and revoke. Suspension only changes a particular membership, not the global user or unrelated schools.
7. Review platform and school audit tables. Sign out and reauthenticate. Repeat with school B to verify isolation. The platform administrator is not automatically a school admin. School admin can't grant platform permissions, invite privileged school administrators, or deactivate management users. Platform can suspend/reactivate an existing school's admin membership except the last active admin.
8. Stop API with Ctrl+C. Persistent synthetic records remain by design. No cleanup deletes your manually created data. Do not use this as a production environment.

## 5. Manual acceptance checklist
- [ ] Framework, all existing 121 baseline tests plus new test assertions, security scans and build pass.
- [ ] Test migrations, database verification, authentication regression, admin:verify:test pass; migration checksums match.
- [ ] Generated persistent admin login + TOTP; wrong password/OTP rejected.
- [ ] Unauthenticated /administration redirects; platform permission denied for teacher; no token leakage.
- [ ] Tenant create, duplicate school code conflict, pending/active/suspend/reactivate/archive paths; stale version rejected.
- [ ] Current prices initially unset; save price with version; trial and tier/slab/cycle/configuration; effective module toggle.
- [ ] Invite correct synthetic identity, cancel pending invitation, duplicate pending denied, wrong identity/expired/reuse denied.
- [ ] School admin member accepted; profile, color and branch/address persisted; academic year, term, class, section, subject.
- [ ] Foreign tenant/parent and stale version denied; date outside year rejected; active child prevents parent archive.
- [ ] Teacher cannot mutate; custom viewer can read setup only; custom revoke and school membership suspend/reactivate enforced.
- [ ] Platform grants screen with two synthetic admins; grant/revoke permission, self-target rejected; last active school admin cannot be suspended.
- [ ] Platform and tenant audit events visible only to authorized roles, unsuccessful writes leave no success event.
- [ ] Refresh/role switching/logout; repeat after API restart; verify persistent test records.
- [ ] Light/dark/theme drawer, compact font, responsive forms/tables, keyboard navigation and empty/error states.
- [ ] Re-run pnpm check, pnpm infra:verify, pnpm auth:verify:test, pnpm admin:verify:test, pnpm redis:verify, pnpm queue:verify.

## 6. Controlled development migration ONLY after test acceptance approval
The new dev gate is deliberately separate from Phase 01F:
```powershell
$env:SCHOOLNEST_ADMIN_DEV_MIGRATION_APPROVED = "YES"
pnpm db:migrate:dev
Remove-Item Env:SCHOOLNEST_ADMIN_DEV_MIGRATION_APPROVED
pnpm db:verify:dev
pnpm infra:verify
```
The dev migration installs tables/catalog, no real identities and no Phase 02 runtime function grant. Session and all existing domain data are retained, no test transactions copied. If any migration fails, STOP. Do not run prisma migrate reset, db push or manually edit the applied migration. Investigate first. Git commit only after review and security verification; preserve private env files.

## 7. Architecture and security review notes
- Existing module, bearer verification and Redis rate limiting reused. New administration actions use one strict discriminated schema. The BFF sends a fixed upstream route using a server-held token, opaque HttpOnly/SameSite cookie. Authenticated actor ID, session ID and selected tenant come from token, not browser body. The dedicated test-only function is bound to a live session, password credential version and confirmed MFA; live platform grants and tenant memberships are checked each call. A direct DB role compromise is outside the guarantee of the trusted service boundary; no production credentials or privileges.
- Platform metadata is closed to public/app/auth direct access. School profile/setup/custom-role tables FORCE RLS including owner, with fixed search_path, scoped composite keys and transaction-local context in one reviewed SECURITY DEFINER function. No dynamic query from user data. Control-plane operations are explicit fixed SQL branches, platform permission-specific. No generic tenant data bypass. The existing Prisma tenant app role's grants stay unchanged. SQL-only constraints are in migration; Prisma models reflect the catalog but must not be used to access closed tables directly.
- Domain mutations and corresponding success audit are atomic. Lifecycle and scope checks lock the relevant school row; optimistic versions protect major records. Privilege changes are serialized. No raw SQL/driver messages returned to client. Audit is runtime append-only, not independently tamper-proof against database owner. Do not claim VAPT or compliance.
- Current lists bounded: schools 25, setup/member pages 100, audit 50; invitation and role/assignment lists are capped. Offset pagination and local connection limits are chosen for initial pilot. Load test on target hardware, add indexes/keyset pagination as growth warrants. Current rate limits use local BFF IP + authenticated-user limits; review production proxy and per-session throttling. Pricing and subscription are configuration only.
- Remaining gates: production authentication and independent authorization/security review, authenticated shared durable BFF sessions with TLS/Secure cookie (local HTTP is intentional), CSRF and proxy review, real email/SMS/WhatsApp provider and invitation enrollment, account/device management and recovery, encrypted/private school logos, full permission catalog, subscription billing/GST/annual discount and usage enforcement, custom branding application, real school dashboard metrics, student/staff import, actual Expo authentication and offline attendance, privacy/consent/audit retention. These original requirements are not removed or marked complete.

## 8. Package verification
- Full pnpm check in development workspace: 125 automated tests passed (82 API, 12 web, 2 mobile, 6 queue, 4 worker, 7 infrastructure, 12 security); 20/20 tasks passed, Prisma schema valid.
- Browser-facing bundle scan: 51 artifacts passed; Android JS export scan: 1 artifact passed.
- Migration and administration SQL operation smoke exercised in isolated PGlite PostgreSQL 17.5 WASM, with database-name/server-major guard substitutions **only in memory for that smoke harness**. This was not a PostgreSQL 19 migration and did not touch schoolnest_test or schoolnest_dev. The shipped migration retains the exact PostgreSQL 19, local DB and role checks. Test-only verification against the actual PostgreSQL 19/Redis services and physical Windows browser is mandatory.
- No test or CI claim is made for the user's machine. No Git commit/push was made. Use this document to complete acceptance before applying to development.
