import type { DatabaseStatus } from "../../infrastructure/database/readiness.ts";

export function createHealthService(isHttpReady: () => boolean,
  databaseStatus?: () => Promise<DatabaseStatus>) {
  return {
    live: () => ({ status: "ok", service: "school-nest-api", check: "liveness" } as const),
    ready: async () => {
      const httpReady = isHttpReady();
      const database = databaseStatus ? (httpReady ? await databaseStatus() : "down") : "not_configured";
      return {
        status: httpReady && isHttpReady() && (!databaseStatus || database === "up") ? "ready" : "not_ready",
        service: "school-nest-api",
        check: "readiness",
        scope: databaseStatus ? "http_database" : "http",
        dependencies: { database, redis: "not_configured" },
      } as const;
    },
  };
}
export type HealthService = ReturnType<typeof createHealthService>;
