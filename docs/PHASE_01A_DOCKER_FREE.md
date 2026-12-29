# Phase 01A revision — decision and acceptance record

## Approved by project owner
- Solo development without Docker; native Windows applications and PostgreSQL.
- PostgreSQL 19 selected instead of 17; one server, two databases, distinct migration/runtime roles and schoolnest schema.
- GitHub repository: javedmalik/SchoolNest.
- Owner reported all ten DB-07 through DB-09 checks PASS (passwords, role/schema permissions, four positive logins, invalid password rejection and two app cross-database rejections).
- Existing architecture and compact design system unchanged. No change to functional scope.

## Proposal / pending
- New read-only verifier adds four negative cross-database checks (including migration roles), negative-password checks for all roles and post-negative positive rechecks. It does not establish tenant RLS, security certification, or isolation from unrelated databases in the same PostgreSQL instance.
- CI source-only verification for now; true PostgreSQL CI integration and Prisma shadow DB handling in Phase 01C. No Docker or database credentials in CI.
- Redis/BullMQ deferred to Phase 01D. PostgreSQL 19 compatibility spike for Prisma, PostGIS, pgvector pending.
- Production infrastructure and HA still undecided.
- Original Phase 00 Word blueprint and original Phase 01A historical verification record preserved; this revision supersedes their local Docker setup and database version only.

## Apply the patch
Extract the update ZIP into the existing school-nest repository root, merging ONLY the provided files. Preserve .env (do not copy any actual credentials into the ZIP).
Remove the obsolete original scaffold files compose.yaml and infrastructure/docker/README.md only if they are unchanged from Phase 01A; if you customized them, archive/review them first. Do not remove any database files or Windows services.
Use README.md for the new workflow. No dependencies changed; retain pnpm-lock.yaml.

## Revision verification
- Frozen lockfile install: PASS; original lockfile unchanged.
- pnpm check: PASS (cached existing API tasks and 7 fresh verifier tests).
- Fresh direct ESLint, TypeScript typecheck, compilation and HTTP smoke tests: PASS (2 tests).
- An additional forced Turbo run was blocked because optional telemetry could disclose environment metadata; direct checks were used instead. CI now opts out of Turbo telemetry; README recommends opting out locally.
- Missing secrets fail closed with exit code 1. .env verified ignored, .env.example not ignored.
- New verifier uses simulated PostgreSQL replies in its unit tests; no live PostgreSQL or Windows access in this execution environment. Run pnpm infra:verify locally for actual SQL and authenticated login verification.
- GitHub workflow YAML validated statically; it has not run on the user's GitHub repository.
- No source commit or remote push performed; this is a delta for user review and application.
