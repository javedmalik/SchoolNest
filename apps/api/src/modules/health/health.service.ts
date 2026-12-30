export function createHealthService(isHttpReady: () => boolean) {
  return {
    live: () => ({ status: "ok", service: "school-nest-api", check: "liveness" } as const),
    ready: () => ({
      status: isHttpReady() ? "ready" : "not_ready",
      service: "school-nest-api",
      check: "readiness",
      scope: "http",
      dependencies: { database: "not_configured", redis: "not_configured" },
    } as const),
  };
}
export type HealthService = ReturnType<typeof createHealthService>;
