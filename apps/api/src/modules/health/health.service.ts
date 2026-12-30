import type { DatabaseStatus } from "../../infrastructure/database/readiness.ts";

export function createHealthService(isHttpReady: () => boolean,
  databaseStatus?: () => Promise<DatabaseStatus>,
  redisStatus?: () => Promise<"up" | "down">) {
  return {
    live: () => ({ status: "ok", service: "school-nest-api", check: "liveness" } as const),
    ready: async () => {
      const httpReady = isHttpReady();
      const [database, redis] = await Promise.all([
        databaseStatus ? (httpReady ? databaseStatus() : "down") : "not_configured",
        redisStatus ? (httpReady ? redisStatus() : "down") : "not_configured",
      ]);
      return {
        status: httpReady && isHttpReady() && (!databaseStatus || database === "up") &&
          (!redisStatus || redis === "up") ? "ready" : "not_ready",
        service: "school-nest-api",
        check: "readiness",
        scope: redisStatus ? (databaseStatus ? "http_database_redis" : "http_redis") : databaseStatus ? "http_database" : "http",
        dependencies: { database, redis },
      } as const;
    },
  };
}
export type HealthService = ReturnType<typeof createHealthService>;
