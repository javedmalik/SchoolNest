# School Nest background worker

Phase 01D separate process in the existing modular monolith repository. Consumes
only synthetic foundation jobs from the fixed environment queue; no database,
tenant, payment, notification or school data access. Run from the root with
`pnpm dev:worker`; use the private app-specific .env. See docs/PHASE_01D.md.
