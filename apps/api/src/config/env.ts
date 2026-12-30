import { isIP } from "node:net";
import { z } from "zod";

const integer = (min: number, max: number, fallback: string) =>
  z.string().regex(/^\d+$/).default(fallback).transform(Number)
    .pipe(z.number().int().min(min).max(max));

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("127.0.0.1").refine((host) => host === "localhost" || isIP(host) !== 0),
  PORT: integer(1, 65535, "4000"),
  API_LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  API_JSON_LIMIT_BYTES: integer(1024, 1048576, "102400"),
  API_CORS_ORIGINS: z.string().optional(),
});

export class ConfigurationError extends Error {
  constructor(keys: string[]) {
    super("Invalid API configuration: " + [...new Set(keys)].join(", "));
    this.name = "ConfigurationError";
  }
}

export function readConfig(env: NodeJS.ProcessEnv) {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigurationError(result.error.issues.map((issue) => String(issue.path[0] ?? "configuration")));
  }
  const parsed = result.data;
  const raw = parsed.API_CORS_ORIGINS ??
    (parsed.NODE_ENV === "production" ? "" : "http://localhost:3000,http://127.0.0.1:3000");
  const origins = raw.trim() ? raw.split(",").map((value) => value.trim()) : [];
  for (const origin of origins) {
    try {
      const url = new URL(origin);
      // Accept exact canonical origins only; paths, credentials, wildcards and null are not origins.
      if (url.origin !== origin || !["https:", "http:"].includes(url.protocol) ||
        (parsed.NODE_ENV === "production" && url.protocol !== "https:")) {
        throw new Error("invalid origin");
      }
    } catch {
      throw new ConfigurationError(["API_CORS_ORIGINS"]);
    }
  }
  return {
    environment: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    logLevel: parsed.API_LOG_LEVEL,
    jsonLimitBytes: parsed.API_JSON_LIMIT_BYTES,
    corsOrigins: [...new Set(origins)],
  };
}
export type ApiConfig = ReturnType<typeof readConfig>;
