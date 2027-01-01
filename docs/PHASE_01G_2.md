# School Nest Phase 01G-2 — Application shell and theme customizer

## Apply
Baseline: Phase 01G-1 web design + Phase 01G-1S import/environment/bundle security + corrected Turbo web task order. Stop the web development server before extraction/checks. Extract the update at repository root; keep the existing package manifest, lockfile, security scripts and corrected turbo.json. No dependency installation, database migration, environment file, Redis or API change is required for this preview.

From PowerShell:
```powershell
Set-Location "D:\School SaaS\school-nest"
pnpm check
pnpm dev:web
```
Open http://127.0.0.1:3000. Stop the dev process before the final pnpm check (Next.js generated types may be shared between dev/build). Run git diff, git status and commit only the update files after verifying the checklist.

## Acceptance (local browser)
1. Desktop: navigation groups expand/collapse; selected section highlighted; Analytics and Admissions scroll to existing dashboard panels; planned modules open an explicit non-connected preview.
2. Desktop: collapse and expand via header; mini icons retain accessible names.
3. Mobile/tablet (320, 390, 768, 900px): navigation is a left modal drawer; no whole-page horizontal overflow; admissions table scrolls inside its region. At 901px desktop navigation returns.
4. Sun/moon header toggle switches mode and updates semantic surfaces, text, controls, cards and charts.
5. Right theme drawer opens/closes via button, Escape and backdrop; keyboard Tab remains inside an open modal; focus returns to trigger.
6. Theme drawer: Light/Dark/System changes work; change OS appearance while System selected and verify live response.
7. All eight presets change accent; custom HEX accepts six digits; malformed values disable apply; test white and black accents (button text stays legible).
8. Header and sidebar colours independently switch between Default/Light/Dark/Primary.
9. Compact/Comfortable, Expanded/Mini, Rounded/Square, Fluid/Boxed affect layout. Verify dark theme with all shell combinations.
10. Refresh and open a second tab on the same origin: preferences persist and synchronize; reset restores the approved default values. Browser storage disabled should not prevent interaction. A brief default theme can be visible before client hydration.
11. Existing admissions search, status, and reset still work; all data is synthetic, no API calls, no frontend dotenv or real user identity.
12. Stop the web server, run pnpm check and confirm lint, typecheck, build, all tests, frontend policy and public bundle scans pass. Review Git status, push after acceptance and confirm CI.

## Boundaries
The School Nest visual identity uses existing compact Plus Jakarta Sans (12px desktop, 14px mobile), PreSkool-derived palette and application-shell patterns, original School Nest icon/wordmark rather than extracting a final logo asset. Preview includes navigation, dashboard cards/charts, admissions, synthetic schedule, leave and notice previews; not a pixel-for-pixel implementation of every supplied Figma frame. No live user, role, school, payment, or personal data. Planned module entries are not authorized routes. Preferences are validated and stored only in browser localStorage; not a security or tenant setting. No inline bootstrap script, new library, secrets or public API exposure. Production CSP and authenticated web integration are a later gate. Browser interaction and visual accessibility must be verified locally; automated tests cover preference parsing, mode resolution, contrast calculations and root attributes, not full browser behavior.
