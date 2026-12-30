# Shared queue infrastructure

Private workspace package for Redis configuration, bounded API connections,
readiness, synthetic cache primitives and BullMQ probe producer/worker.
Build into dist with `pnpm queue:build`; no generated output committed.
Local development/test only; no production credentials, public job endpoint or
business data. Fixed queue/prefix names and bounded job retention. Redis remains
non-authoritative; future transactional outbox and tenant isolation are mandatory.
