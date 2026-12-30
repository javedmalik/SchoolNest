import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.ts";
import type { LocalDatabaseConfig } from "./database-config.ts";

export function createDatabase(config: LocalDatabaseConfig) {
  // Single bounded pool per process. Never use migration credentials here.
  const adapter = new PrismaPg({
    ...config, ssl: false, max: 5, idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 2_000, statement_timeout: 2_000,
    query_timeout: 3_000, application_name: "school-nest-api",
  }, { schema: "schoolnest" });
  const client = new PrismaClient({ adapter });
  async function check() {
    const rows = await client.$queryRaw<{ db: string; role: string; major: number }[]>`
      SELECT current_database()::text AS db, current_user::text AS role,
      current_setting('server_version_num')::int / 10000 AS major
    `;
    const row = rows[0];
    if (row?.db !== config.database || row.role !== config.user || row.major !== 19)
      return false;
    const foundation = await client.databaseFoundation.findUnique({ where: { id: 1 } });
    return foundation?.schemaVersion === 1;
  }
  return { client, check, close: () => client.$disconnect() };
}
