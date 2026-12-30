import { Router } from "express";
import { healthRoutes } from "../../modules/health/health.routes.ts";
import type { HealthService } from "../../modules/health/health.service.ts";

export function createV1Router(health: HealthService) {
  const router = Router({ caseSensitive: true, strict: true });
  router.use("/health", healthRoutes(health, true));
  return router;
}
