import express from "express";
import type { Logger } from "pino";
import { readConfig, type ApiConfig } from "./config/env.ts";
import { createLogger } from "./infrastructure/logging/logger.ts";
import { requestContext } from "./common/middleware/request-context.ts";
import { configureSecurity } from "./common/middleware/security.ts";
import { errorHandler, notFound } from "./common/middleware/error-handler.ts";
import { createHealthService } from "./modules/health/health.service.ts";
import { healthRoutes } from "./modules/health/health.routes.ts";
import { createV1Router } from "./routes/v1/index.ts";

import type { DatabaseStatus } from "./infrastructure/database/readiness.ts";

type AppOptions = { redisStatus?: () => Promise<"up" | "down">; databaseStatus?: () => Promise<DatabaseStatus>; config?: ApiConfig; logger?: Logger; isHttpReady?: () => boolean };

export function createApp(options: AppOptions = {}) {
  const config = options.config ?? readConfig(process.env);
  const logger = options.logger ?? createLogger(config);
  const app = express();
  app.set("case sensitive routing", true);
  app.set("strict routing", true);
  app.use(requestContext(logger));
  configureSecurity(app, config);
  const health = createHealthService(options.isHttpReady ?? (() => true), options.databaseStatus, options.redisStatus);
  app.use("/health", healthRoutes(health, false));
  app.use("/api/v1", createV1Router(health));
  app.use(notFound);
  app.use(errorHandler(logger));
  return app;
}
