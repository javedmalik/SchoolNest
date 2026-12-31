import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import type { ApiConfig } from "../../config/env.ts";
import { AppError } from "../errors/app-error.ts";

export function configureSecurity(app: Express, config: ApiConfig) {
  app.disable("x-powered-by");
  app.disable("etag");
  app.set("trust proxy", false);
  app.use(helmet({
    ...(config.environment === "production" ? {} : { strictTransportSecurity: false }),
    contentSecurityPolicy: {
      directives: config.environment === "production" ? {} : { "upgrade-insecure-requests": null },
    },
  }));
  const origins = new Set(config.corsOrigins);
  app.use(cors({
    origin: (origin, callback) => {
      if (origin === undefined) return callback(null, false);
      if (origins.has(origin)) return callback(null, true);
      return callback(new AppError("CORS_ORIGIN_DENIED"));
    },
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-School-Id"],
    exposedHeaders: ["X-Request-Id"],
    credentials: false,
    maxAge: 600,
  }));
  app.use("/api/v1", express.json({ limit: config.jsonLimitBytes, strict: true, inflate: false }));
}
