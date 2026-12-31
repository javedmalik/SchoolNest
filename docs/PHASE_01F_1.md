# Phase 01F-1 — Identity, Authentication and Authorization database foundation
31 December 2026 | Test database first | One additive migration

## Scope and requirements

Phase 01E-3 accepted: 65 automated tests, test/development RLS and Prisma
transaction checks, Redis/BullMQ regression, clean Git and CI. Keep the modular
Express/TypeScript monolith, Prisma 7.10.1, native PostgreSQL 19 and existing Redis
Docker setup. No packages, new database, service, runtime route, role or secret.

The PRD requires phone OTP for users, email/password for staff/admin,
privileged MFA (admin, management, accountant, HR), multi-school/child
selection, multiple roles per person, 30-minute web idle timeout, device
sessions and revocation. The global identity and separate membership design was
recorded in Phase 00. This phase stores only the underlying identities and
relationships. Remaining requirements are retained, not implemented or removed.

## Schema

| Table | Scope | Purpose |
| --- | --- | --- |
| schoolnest.users | Global | Canonical actor UUID, display name, lifecycle, version and UTC timestamps |
| schoolnest.login_identities | Global | Normalized contact identifier, owning user, kind EMAIL/PHONE and nullable verification timestamp |
| schoolnest.school_memberships | Authorization control plane | Existing school FK and global user FK, composite primary key (school_id, user_id), lifecycle, version and timestamps |

- User, membership default PENDING; ACTIVE, SUSPENDED and ARCHIVED supported.
- Login identities start unverified; storing a contact does not establish proof
  of ownership or permit a sign-in. No credential, OTP or token is stored.
- Unique (kind, normalized_value) globally and unique (user_id, kind). Proposed
  conservative initial policy: one phone and one email per user; canonical
  lowercase ASCII email subset, E.164-format phone (not telecom validation);
  no case-dependent email account or automatic account linking. International
  email and additional identifiers/provider subject mappings are extension
  points requiring review. A shared family number identifies an account, not
  each child; student-login method, independent contact ownership, collision
  handling, account recovery and reassignment remain decisions. Never
  auto-link existing accounts based only on an unverified contact.
- All identities remain globally unique even if pending/archived; future
  authorized migration/recovery/erasure process must address reclamation,
  retention and verified transfer. No irreversible real data in this phase.
- Membership PK prevents duplicates and enables later composite FK for
  RoleAssignment. Reverse (user_id, school_id) B-tree supports school selection
  after verified global authentication. No role column: one user may later hold
  multiple roles in each school, and scope is a separate consideration.
- All FKs use ON DELETE/UPDATE RESTRICT. No cascading account or school deletion.
  SQL-managed timestamps and version checks do not automatically advance;
  future reviewed write operations must explicitly update them and enforce
  permitted lifecycle transitions, concurrency and required audit events.
- A user or membership being ACTIVE alone is not sufficient authorization;
  real identity verification, active school, membership, session and operation
  permissions are required. Real lifecycle transition policy is deferred.

## Access model (important)

The new tables are global authorization/registry metadata, not tenant-facing
business tables. As with the existing school master, no runtime SELECT, DML,
type usage, or column grants; no PUBLIC grant. The migration owner owns all
three tables and all enums. This closed control plane uses ACL denial in test
AND dev, not a broad RLS exception or runtime policy. No new security-definer
functions or privileged app credential. Never use the migrator account for API
requests. In Phase 01F-5 a reviewed narrow identity/membership resolver and
tenant role/access model must be approved before granting access. Real
school-owned business tables will require enforced RLS, composite FKs and
authorization as established in 01E; existing canary RLS remains unchanged.
No public routes, so generated Prisma delegates do not confer DB access.
Synthetic verifier uses owner only on test, not dev.

## Migration and safety

New migration: `20261231000200_identity_membership_foundation`.
It uses one transaction, checks actual session/current role, server major 19,
local dev/test DB names, migration owner and privileged-role flags. No seeds,
no UPDATE/DROP of existing data. All three earlier migration files are unchanged.
Prisma model relations are added without altering existing school columns.

The existing db-local.mjs gate now checks all four migration checksums and
verifies all old Phase 01E-3 checks plus the identity catalog (ownership,
columns, constraints, enums, index) and runtime-denial probes. Test-only fixtures
check actual PG19 migrator session before BEGIN. They create two synthetic
schools and users, attach both phone and email to one account, attach one
user to two schools, validate defaults, constraints and school-specific
lifecycle storage, use SAVEPOINT for expected failures, and ALWAYS ROLLBACK.
No provider or communication invoked. Fixture email uses example.invalid;
the phone-format string is synthetic. The expected PostgreSQL 19 SQLSTATE for
RESTRICT deletion is 23001 as verified in 01E-2, while orphan FKs use 23503.
The final query confirms all fixture rows absent. Dev does not run fixture DML.

## Test-first application

1. Extract only the included paths into existing repository. Keep .env files,
   Docker, package manifests and prior migrations intact. Confirm prior state
   committed and that only seven delta files appear.
2. From repository root on Windows PowerShell:

```powershell
$env:TURBO_TELEMETRY_DISABLED = "1"
pnpm check
pnpm infra:verify
```

Expected automated suite: 72 tests (55 API, 6 queue, 4 worker, 7 infra), zero
failures, Prisma generate/validate plus lint, typecheck and build. Local test
database has pending migration before this step; do not run verify-only until
migration has been deployed.

3. Make sure actual PostgreSQL 19 is listening on the configured port. If
   infra:verify fails, stop and resolve connection/version/role errors; do not
   modify credentials, permissions or migration scripts to force a pass.

```powershell
pnpm db:migrate:test
```

Expected additional results (previous checks still pass):

```text
PASS: Prisma migrate deploy — schoolnest_test
PASS: test — identity and membership catalog, keys, enums, indexes and owner-only grants
PASS: test — global user, unverified email/phone and multi-school membership defaults
PASS: test — identifier normalization, uniqueness, composite membership, FK and lifecycle constraints
PASS: test — membership lifecycle independent per school; all synthetic identity fixtures rolled back
PASS: test — identity and membership runtime table, column and enum access denied
PASS: Phase 01F-1 test database foundation
```

Then repeat read/rollback verification:

```powershell
pnpm db:verify:test
```

Stop on any failure and send sanitized output. Do not use migrate reset,
db push, migrate dev, drop/create database, edit applied migration, seed or
grant app access. Stop here and report results to project owner; no dev migration
until test acceptance. Real PostgreSQL 19 required: workspace check is not
certification of the owner's database.

## Controlled development migration after separate test approval

The existing dev command rechecks the test gate before deploying. Back up
schoolnest_dev using pgAdmin or protected local pg_dump (do not expose password;
store backup outside repository). Confirm current database/role/checksums and
no migration drift. Only after test approval:

```powershell
pnpm db:migrate:dev
pnpm db:verify:dev
```

No user/membership fixture writes in dev. New tables are initially empty
without seeds. Existing school and foundation data unchanged.
Verify Redis/BullMQ, API health/worker smoke, check Git diff and secrets,
commit only delta, push normally, confirm CI. CI does not use local PG secrets
or run PostgreSQL 19 live tests; the local gate remains mandatory.

## Test acceptance checklist

- [ ] 72 automated tests, lint/typecheck/build and Prisma schema validation pass.
- [ ] All 12 PostgreSQL infrastructure checks pass.
- [ ] Test migration deploy and repeated verify pass, all four checksums match.
- [ ] Three tables, three enums, keys and index verified; all owner-only ACLs.
- [ ] UUID, pending defaults and unverified contact verified.
- [ ] Multi-school membership, uniqueness and per-school lifecycle verified.
- [ ] Invalid normalized identifiers/duplicate contacts and FK errors denied.
- [ ] Synthetic user/identity/school/membership rows rolled back, no commit.
- [ ] Runtime table/column/type grants denied with SQLSTATE 42501.
- [ ] All existing RLS/Prisma transaction checks still pass.
- [ ] No dev migration until owner approves.

## Pending decisions / next checkpoints

- Identity provider (PRD suggested Keycloak/AWS; self-managed authentication vs
  external provider still requires explicit approval), login normalization and
  contact proof, recovery, alternate login for minors with shared contacts.
- Password hashing/credential storage and OTP, enumeration resistance, rate
  limits and lockout; no raw credentials or hard-coded secrets.
- Session/token rotation, revocation, web idle timeout and privileged MFA.
- Roles, permission catalog, scoped role assignments referencing membership,
  platform admin distinct from school membership, no implicit super-admin.
- Authenticated tenant integration: verified token/server-side selection,
  membership and school status, per-action RBAC, scoped SQL privileges.
- Privacy/DPA, consent, retention/erasure, audit and platform bootstrap.
