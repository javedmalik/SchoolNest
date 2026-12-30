# Shared database package (reserved)

Phase 01C keeps the single Prisma client in apps/api/src/infrastructure/database
and schema/migrations in apps/api/prisma. Extract shared runtime code when the
worker needs it; avoid a second client or premature abstraction. Do not duplicate
migration history or give application processes migration credentials.
