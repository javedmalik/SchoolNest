import pino, { type DestinationStream } from "pino";
import type { ApiConfig } from "../../config/env.ts";

export function createLogger(config: ApiConfig, destination?: DestinationStream) {
  // Log only selected metadata. Redaction is defense in depth, not permission to log request data.
  const options: pino.LoggerOptions = {
    name: "school-nest-api",
    level: config.logLevel,
    base: { service: "school-nest-api", environment: config.environment },
    redact: {
      paths: [
        "password", "token", "accessToken", "refreshToken", "authorization", "cookie",
        "headers.authorization", "headers.cookie", 'headers["set-cookie"]',
        "req.headers", "req.body", "req.query", "res.headers", "res.body",
        "body", "query", "url", "err", "error", "stack",
      ],
      remove: true,
    },
  };
  return destination ? pino(options, destination) : pino(options);
}
