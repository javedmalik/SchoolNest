import { createServer } from "node:http";
import { createApp } from "./app.ts";
import { readConfig, ConfigurationError } from "./config/env.ts";
import { createLogger } from "./infrastructure/logging/logger.ts";

function main() {
  const config = readConfig(process.env);
  const logger = createLogger(config);
  let ready = false;
  let stopping = false;
  const server = createServer(createApp({ config, logger, isHttpReady: () => ready }));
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
      clearTimeout(timer);
      if (error) process.exitCode = 1;
      logger.info("api_shutdown_complete");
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
