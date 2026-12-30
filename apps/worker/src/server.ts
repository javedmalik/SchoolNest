import pino from "pino";
import { createProbeWorker, readRedisConfig } from "@school-nest/queue";

function main() {
  const config = readRedisConfig(process.env);
  const level = process.env.WORKER_LOG_LEVEL ?? "info";
  if (!["fatal", "error", "warn", "info", "debug", "trace", "silent"].includes(level))
    throw new Error("Invalid WORKER_LOG_LEVEL.");
  const logger = pino({ level, base: { service: "school-nest-worker", environment: config.environment } });
  // Only synthetic metadata. No raw driver errors, job payloads, results or credentials.
  let lastError = -Infinity;
  let connected = false;
  const worker = createProbeWorker(config, () => {
    connected = false;
    if (Date.now() - lastError > 10_000) { lastError = Date.now(); logger.warn("worker_redis_error"); }
  });
  worker.on("ready", () => { connected = true; logger.info("School Nest worker ready"); });
  worker.on("completed", () => logger.info("foundation_job_completed"));
  worker.on("failed", () => logger.warn("foundation_job_attempt_failed"));
  worker.on("stalled", () => logger.warn("foundation_job_stalled"));
  let stopping = false;
  function stop() {
    if (stopping) return;
    stopping = true;
    logger.info("worker_shutdown_started");
    const deadline = setTimeout(() => { logger.error("worker_shutdown_timeout"); process.exit(1); }, 15_000);
    deadline.unref();
    // If Redis never connected or is currently unavailable, do not wait indefinitely
    // for a blocking connection. Any unfinished jobs are subject to stalled recovery.
    if (!connected) logger.warn("worker_shutdown_disconnected");
    void worker.close(!connected).then(() => logger.info("worker_shutdown_complete"), () => {
      logger.error("worker_shutdown_failed"); process.exitCode = 1;
    }).finally(() => clearTimeout(deadline));
  }
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, stop);
  void worker.run().catch(() => { if (!stopping) { logger.error("worker_run_failed"); process.exitCode = 1; stop(); } });
}
try { main(); } catch { console.error("Invalid local worker configuration. Check the worker environment."); process.exitCode = 1; }
