import { createRedisClient, createRedisReadiness, readRedisConfig } from "@school-nest/queue";
import { createServer } from "node:http";
import { createApp } from "./app.ts";
import { readConfig, ConfigurationError } from "./config/env.ts";
import { createDatabase } from "./infrastructure/database/database.ts";
import { readLocalDatabaseConfig } from "./infrastructure/database/database-config.ts";
import { createDatabaseReadiness } from "./infrastructure/database/readiness.ts";
import { createLogger } from "./infrastructure/logging/logger.ts";

function main() {
  const config = readConfig(process.env);
  const logger = createLogger(config);
  let database: ReturnType<typeof createDatabase>;
  try { database = createDatabase(readLocalDatabaseConfig(process.env)); }
  catch { throw new ConfigurationError(["SCHOOLNEST_DB_HOST", "SCHOOLNEST_DB_PORT", "SCHOOLNEST_DB_PASSWORD", "NODE_ENV"]); }
  const databaseStatus = createDatabaseReadiness(database.check);
  let redisConfig;
  try { redisConfig = readRedisConfig(process.env); }
  catch { throw new ConfigurationError(["SCHOOLNEST_REDIS_HOST", "SCHOOLNEST_REDIS_PORT", "SCHOOLNEST_REDIS_PASSWORD"]); }
  let lastRedisError = -Infinity;
  const redis = createRedisClient(redisConfig, () => {
    if (Date.now() - lastRedisError > 10_000) { lastRedisError = Date.now(); logger.warn("redis_connection_error"); }
  });
  const redisStatus = createRedisReadiness(async () => redis.status === "ready" && await redis.ping() === "PONG");
  let ready = false;
  let stopping = false;
  const server = createServer(createApp({ config, logger, isHttpReady: () => ready, databaseStatus, redisStatus }));
  // Bounded HTTP timeouts; proxy/TLS settings and workload-specific limits come later.
  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 5_000;
  server.on("error", () => {
    logger.fatal({ code: "LISTENER_ERROR" }, "api_listener_failed");
    process.exitCode = 1;
    stop();
  });
  function stop() {
    if (stopping) return;
    stopping = true;
    ready = false;
    logger.info("api_shutdown_started");
    const timer = setTimeout(() => {
      logger.error("api_shutdown_timeout");
      server.closeAllConnections();
      process.exit(1);
    }, 10_000);
    timer.unref();
    server.close((error) => {
      if (error) process.exitCode = 1;
      redis.disconnect();
      void database.close().catch(() => {
        logger.error("database_shutdown_failed");
        process.exitCode = 1;
      }).finally(() => {
        clearTimeout(timer);
        logger.info("api_shutdown_complete");
      });
    });
    server.closeIdleConnections();
  }
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, stop);
  server.listen(config.port, config.host, () => {
    ready = true;
    logger.info({ host: config.host, port: config.port }, "School Nest API listening");
  });
}

try { main(); }
catch (error) {
  // Configuration errors contain key names only, never actual values.
  console.error(error instanceof ConfigurationError ? error.message : "API startup failed.");
  process.exitCode = 1;
}
