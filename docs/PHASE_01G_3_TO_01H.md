# School Nest — consolidated Phases 01G-3 through 01H
Base: main commit 135c788 (Phase 01G-2 accepted, 115 baseline tests). Only new/updated files. No database migration, credential provisioning, schema edit, or change to normal API port 4000. All new web/mobile features are test/preview foundations, not a production deployment. Existing design preview remains at /.

## Scope
| Phase | Included | Gate still pending |
|---|---|---|
| 01G-3 | Reusable form, selection, data table (search/sort/page), buttons, statuses, feedback, date, local file selection, progress, avatar, breadcrumb, step/disclosure, segmented controls and existing drawers; showcase at /components | Local browser accessibility and UI acceptance; advanced remote data/filter/selection, upload, richer UI refinements as domain modules require |
| 01G-4 | Password, phone OTP, MFA/recovery verification, forgot/reset forms at /sign-in | Test delivery and actual browser interaction; real SMS/email, MFA enrollment/recovery lifecycle, verified invitations |
| 01G-5 | Same-origin local route; opaque HttpOnly SameSite=Strict session ID; API tokens held only in memory on the Next server, no browser local/session storage; serialized refresh and logout; production route disabled | Live PostgreSQL19/Redis browser run; production TLS/Secure cookie, shared BFF session store/CSRF review, rate-limit/proxy design, VAPT |
| 01G-6 | Server-verified active memberships and school selection, only school.read and school.manage permission-based scope/navigation | Real school names/profile, platform admin and full domain permission catalog, negative browser checks |
| 01G-7 | /workspace displays the live test school ID and API-confirmed permissions, no real metrics or demo stats represented as authenticated data | Real dashboard APIs, identity/profile data, domain modules |
| 01H | Expo SDK 58 Android/iOS project, TypeScript, Plus Jakarta Sans, 14-point body, responsive role-preview tiles, light/dark/system, local CLI sanitized environment, native JS export | Device/emulator testing, OS support (including original Android 8 target), app size, secure native auth/API transport, offline SQLite, signing/store release |

The existing test auth service implements identity/membership and only school.read/manage; no business permissions or real self-service onboarding exist. A selected school ID is not authorization. Every context operation calls the backend. The school picker shows IDs because the existing memberships endpoint returns only IDs. Role labels in mobile are explicitly synthetic, not authentication. A live application must not consume this local test gateway, and a production build deliberately returns 404 for all POST requests to /api/session.

## Apply (Windows)
1. Stop all web/API/worker processes. Back up project and review Git status. Extract the archive into D:\School SaaS\school-nest, not a nested folder.
2. Run pnpm install --frozen-lockfile; lockfile pins Expo SDK-compatible native packages. Expo brings additional transitive dependencies; package policy expanded only to the listed public native deps. The existing web/React version is unchanged (mobile uses the SDK-required React 19.3.0 separately).
3. pnpm check (includes web build, Android JavaScript export, source/secret scans, public browser and Android JS bundle scans, regression tests). This is not a signed Android APK/IPA or VAPT. Stop any dev server before build.
4. pnpm security:verify and git status; no .env, passwords, generated folders, exports or signing credentials should be committed.

## Web design preview
Terminal A: pnpm dev:web. Open http://127.0.0.1:3000/ and /components. Existing dashboard remains synthetic. Theme drawer, compact font, colours and density remain. No backend needed for component showcase.

## Real test-only browser authentication
The previous Phase 01F role and .env.auth-test must already exist. Use only local PostgreSQL 19 schoolnest_test and the existing test Redis on port 6382. Do not change your schoolnest_dev setup, create production role, or point this script to real data.

Terminal B (repo root, interactive):
    pnpm db:verify:test
    pnpm auth:verify:test
    pnpm auth:browser:test

The last command checks the test identity, creates random temporary synthetic teacher and administrator records, starts an isolated API on 127.0.0.1:4100, and displays one-time test credentials and synthetic OTPs in the private interactive terminal. Do not redirect this terminal to logs, screenshot credentials, share its output, or run in CI. No external email/SMS is sent. The production/dev server is unchanged. The synthetic teacher can select two schools; the synthetic admin has one school and requires TOTP. For the latter use the generated test secret in a local authenticator (the script prints it once). Never enroll a real account. If no test runtime is running, login fails closed with a safe service message.

Terminal A: pnpm dev:web. Use exactly http://127.0.0.1:3000/sign-in or http://localhost:3000/sign-in, consistently. Do not expose the test web/API to a public network. Port 4100 and Next port 3000 are fixed. Auth gateway is enabled only in Next development; a production build is for preview/build verification only. Auth cookie has HttpOnly/SameSite Strict/path restricted, non-Secure solely for the local HTTP test. Production must use TLS/Secure, a shared durable session store, explicit origin and trusted proxy design and an independent security review. Restarting Next clears in-memory sessions; sign in again. Background sessions are capped, expire after 30 min inactivity / 7 days absolute; every protected call verifies the backend. Concurrent operations on a single session are rejected; refresh is serialized. No tokens are persisted client-side. If logout revocation fails, the gateway removes the local session and reports that backend revocation was not confirmed.

Manual acceptance:
- Anonymous /workspace redirects to sign-in; incorrect password returns a safe error.
- Teacher password sign-in, two-school selection, refresh/reload and school switch (only selected school is shown).
- Teacher cannot see management entry. School admin MFA sign-in exposes school.manage only when backend confirms it. Foreign/non-member ID request is denied.
- Phone OTP and reset-code requests use terminal-delivered codes; correct OTP/reset works, reused/wrong code denied, correct new password works and old password fails. No account registration or real messages.
- Logout then reload /workspace redirects; revoked sessions fail; verify no access/refresh tokens in browser network response, localStorage/sessionStorage, or cookies (only opaque test ID).
- Origin spoof from a different website denied; invalid schema, content type, oversized body and missing cookie denied. Production build gateway disabled.
- Stop terminal B with Ctrl+C and confirm synthetic cleanup PASS. Abrupt process termination can leave tagged synthetic fixtures; inspect schoolnest_test only, never broad-delete or reset DB. Test integration is not a production-security certification.
- Repeat prior 15 UI checks and verify dark theme in /components, /sign-in and /workspace.

## Mobile (Expo foundation)
    pnpm check:mobile
    pnpm dev:mobile

Use supported Android emulator on the same Windows machine, follow Expo CLI instruction to start Android, or configure a compatible test device separately. No LAN/public auth API is exposed to mobile. Android JavaScript export is generated by pnpm check:mobile and scanned; native Android Studio/EAS build and iOS device/simulator acceptance are separate. SDK 58 requirements must be verified against the PRD Android 8/2 GB/40 MB targets; do not promise compatibility. Role tiles only change the synthetic preview; no actual login, storage of tokens, offline record capture, or notifications. Secure native storage and transport will be designed with actual mobile authentication. No production app ID reservation, signing or publication.

## Final Git verification
After the local acceptance tests (including auth synthetic cleanup) pass: git diff --check; review changes, stage only archive files; git diff --cached --stat; pnpm check; commit and push; confirm GitHub Actions. Do not claim completion of production or pilot features until their external gates pass.
