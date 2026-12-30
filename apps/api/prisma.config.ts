import { defineConfig } from "prisma/config";

// Only the guarded local migration command supplies this URL.
// Generation and validation work without database credentials.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  ...(process.env.SCHOOLNEST_MIGRATION_URL
    ? { datasource: { url: process.env.SCHOOLNEST_MIGRATION_URL } }
    : {}),
});
