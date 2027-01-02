# Phase 02 UI — SaaS and school administration refinement

## Baseline and installation
Apply only after the consolidated Phase 02 SaaS & School Administration update. This package is an incremental update, not a complete repository. The user reported all 16 functional checks passed, including 27 setup records in Demo Public School A. This package does not create, delete or migrate any database record. Do not rerun account provisioning, reset a database, edit applied migrations, or replace any private environment file.

1. Stop the running Next.js dev server and the Phase 02 test API with Ctrl+C. Review/backup your existing Phase 02 source changes and database according to your local procedure.
2. Extract this ZIP into `D:\\School SaaS\\school-nest` (the directory containing package.json), retaining the paths. Overwrite only the listed files. No dependency or lockfile change.
3. From the project root, run:
   ```powershell
   pnpm install --frozen-lockfile
   pnpm check
   pnpm infra:verify
   pnpm redis:verify
   pnpm queue:verify
   pnpm db:verify:test
   pnpm auth:verify:test
   pnpm admin:verify:test
   ```
   Ensure native PostgreSQL 19 and both dedicated Redis Docker containers are running before integration checks. All database verification is against the existing isolated local configuration, and the admin verification uses synthetic fixtures. Do not interrupt fixture verification or run database reset.
4. Terminal 1: `pnpm admin:serve:test`. Terminal 2: `pnpm dev:web`. Use http://127.0.0.1:3000/sign-in (consistent loopback host), existing provisioned account credentials and current MFA code. Restarting Next clears the in-memory test browser session; re-login is expected. Do not run the old ephemeral auth:browser:test simultaneously.
5. Open Administration and invitations from Workspace, or http://127.0.0.1:3000/administration.
6. Sign in with existing platform account first; school administrators: choose authorized school in sidebar and click Open school. No new data setup is required.

## Implemented
- Shared authenticated administration shell: responsive sidebar, expandable groups, mini sidebar, mobile drawer, account menu, breadcrumb, skip link, light/dark/system modes, existing theme preferences and compact design tokens. Existing local Next BFF remains the only client communication path.
- Platform dashboard based on actual status counts; school directory with server search/status filter and server batch pagination; separate onboarding view; details with Registry/lifecycle, Subscription, Features and Administrators/invitations tabs. Subscription, feature and school invitation menu entries open the school directory with the corresponding details tab preselected. Pricing, administrators and audit each have dedicated views.
- School dashboard, profile, branch/year/term/class/section/subject views, subscription and effective entitlements, users/invitations, custom roles and audit. Existing APIs, business rules, versions, composite FKs, RLS, SQL and Prisma unchanged. Data is reloaded on school navigation and after mutations. Teacher custom viewer has no mutation controls; backend authorization is authoritative. 
- Master create/edit and price edit drawers; inputs clear after successful creation; role member names include role codes; class order and parent labels derived from returned IDs (no fake data); archived/enabled/status badges; Indian timestamp display; exact rupee-to-integer-paise conversion with blank preserved as null. Lifecycle and archive confirmations; audit starts loading on navigation and can be refreshed. Known authorized IDs display corresponding loaded names where possible; unresolved IDs stay visible.
- Onboarding checks each category independently: school context, nonempty saved profile, active branch + subject and at least one term/year and section/class relationship, and an active staff member (not school-admin invitation alone). This is an initial minimum setup checklist, not confirmation of complete academic coverage.
- Small security refinement: school.* calls through the session gateway now require a schoolId comparison guard. The gateway checks it against the server-held selected school before forwarding. It is NOT forwarded as actor/tenant authority; that comes from the authenticated token. A stale tab with another selected school cannot submit to that scope. No relaxed permissions, no production gateway activation. All updated web callers and gateway regression test shipped together.

## Functional acceptance (local TEST only)
- [ ] Existing login/MFA, platform and school permissions, old 27 records remain intact.
- [ ] Platform dashboard, school search/filter/batches and detail tabs, including subscription/features/invitations shortcut menus work with existing school.
- [ ] School onboarding form, duplicate school code rejection, lifecycle confirmation and effective entitlements; test only with synthetic record, restore state after.
- [ ] Pricing drawer accepts e.g. 1234.05 INR and displays it as INR; test null clearing; restore original value. No charge or invoice.
- [ ] School admin menus: profile, branches, years, terms, classes, sections, subjects, users, roles, subscription, audit.
- [ ] Class VI–X default order; section rows display parent class; terms display academic year and dates; verify actual parent mapping.
- [ ] Add/edit/archive a temporary synthetic master using drawer; invalid date/duplicate/foreign parent rejected; version conflict safe; clear creation form after success.
- [ ] Existing Teacher/Academic Coordinator membership: viewer can read master pages but cannot create/edit/archive/manage; revoke and verify server denies; restore only desired test assignments.
- [ ] In two tabs under same login select different authorized schools from each; submit stale tab's school operation; expected safe denial, no write in either wrong scope; reload/reselect before proceeding.
- [ ] Member dropdown labels include current roles, custom role/member names display for loaded entries; invite/accept/revoke behavior preserved.
- [ ] Audit automatically loads on entry, refresh and pagination work; scoped actor/target names only when resolved; unknown UUID remains.
- [ ] Desktop and narrow viewport: sidebar collapse/expand, mobile drawer, keyboard navigation, focus, theme colors, light/dark/system, no unexpected console runtime errors; horizontal scrolling limited to tables.
- [ ] Existing school selection, refresh, sign-out and session expiration work. Reload test API and verify persistent data.
- [ ] All automated and native database/Redis regression commands pass.

## Deliberate scope limits
The existing `/administration` route has individual navigation views, not separate deep-linkable Next.js routes. Forms besides master and price editors stay inline on their dedicated pages. No new backend endpoints or schema migrations. Existing bounded server directory (25), audit (50), membership (100), invitations (50), and custom assignment (500) limits remain. Table search/sort is local to the loaded batch; school directory search/status is server-side. Master list loads 100 initially with explicit Load more masters up to a 1,000-record pilot limit; missing parent display is explicit, not invented. Server-side type filtering/keyset paging, globally resolved audit names, broader permission catalog, production-grade durable sessions, security review, actual subscription billing/GST/provider communication, staff and student modules/mobile authentication/offline attendance remain pending. The read-only viewer must still have the server-confirmed setup.read grant. No live users or records.

## Verification performed in scratch
Final `pnpm check` exited 0: 20/20 Turbo tasks, 131 automated tests (82 API, 18 web, 2 mobile, 6 queue, 4 worker, 7 infrastructure-script, 12 security-script), Prisma schema valid, 51 browser-facing bundle artifacts and 1 Android bundle artifact scanned. The extra tests cover parent mapping/default class order, calendar dates, exact INR conversion, onboarding status, member labels, MFA/navigation rules, and an extended gateway test for wrong/missing scope and stale mutation denial. No Git push, native PostgreSQL 19 migration, real database state modification, remote CI or user Windows browser validation performed. Chromium launch could not run in this workspace because its actual binary was missing; visual and interaction acceptance remains required locally. This is not a production security certification.

## Final Phase 02 gate (after Windows/browser tests pass)
Use the original docs/PHASE_02_SAAS_AND_SCHOOL_ADMINISTRATION.md controlled dev migration section. Only after all functional and regression tests pass, approve the existing additive Phase 02 migration to schoolnest_dev. UI update itself has no migration. No test data should be copied into dev; dev remains closed to this local test runtime. Verify development read-only and Git secret policy, stage only reviewed Phase 02 changes, inspect staged diff, run check, commit/push and verify GitHub Actions. Continue Phase 03 admissions only after that gate.
