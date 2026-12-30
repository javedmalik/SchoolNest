import { Queue, Worker, UnrecoverableError, type JobsOptions } from "bullmq";
import { z } from "zod";
import { DEV_REDIS_PORT, TEST_REDIS_PORT, type RedisConfig } from "./config.ts";
import { createRedisClient, redisOptions } from "./redis.ts";

export const PROBE_QUEUE = "foundation-probe";
export const PROBE_NAME = "foundation.probe.v1";
const payload = z.strictObject({
  probeId: z.uuid(),
  failAttempts: z.union([z.literal(0), z.literal(1), z.literal(3)]),
});
export type ProbePayload = z.infer<typeof payload>;
export type ProbeResult = { probeId: string; processed: true };
export const probeJobOptions: JobsOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: 500 },
  removeOnComplete: { age: 86_400, count: 1_000 },
  removeOnFail: { age: 604_800, count: 1_000 },
};

export function probeJobId(id: string) {
  if (!z.uuid().safeParse(id).success) throw new Error("Invalid probe id.");
  return "probe-" + id;
}

// Side-effect-free deterministic result. Real idempotent business processing is a later gate.
export async function processProbe(job: { name: string; id?: string; data: unknown; attemptsMade: number }): Promise<ProbeResult> {
  const parsed = payload.safeParse(job.data);
  if (job.name !== PROBE_NAME || !parsed.success || job.id !== probeJobId(parsed.data.probeId))
    throw new UnrecoverableError("INVALID_FOUNDATION_JOB");
  if (job.attemptsMade < parsed.data.failAttempts)
    throw new Error("SYNTHETIC_RETRY");
  return { probeId: parsed.data.probeId, processed: true };
}

function assertQueueTarget(config: RedisConfig) {
  if (config.port !== (config.environment === "test" ? TEST_REDIS_PORT : DEV_REDIS_PORT))
    throw new Error("Queue operations require the dedicated environment port.");
}

export function createProbeProducer(config: RedisConfig, onError: () => void = () => {}) {
  assertQueueTarget(config);
  const connection = createRedisClient(config, onError);
  const queue = new Queue<ProbePayload, ProbeResult>(PROBE_QUEUE, {
    connection, prefix: config.prefix, defaultJobOptions: probeJobOptions,
  });
  queue.on("error", () => onError());
  return {
    queue,
    async add(input: ProbePayload) {
      const value = payload.parse(input);
      if (connection.status !== "ready") throw new Error("REDIS_NOT_READY");
      // A lost reply is ambiguous: retry using the same job ID, not a fresh ID.
      return queue.add(PROBE_NAME, value, { jobId: probeJobId(value.probeId) });
    },
    async close() { try { await queue.close(); } finally { connection.disconnect(); } },
  };
}

export function createProbeWorker(config: RedisConfig, onError: () => void = () => {}) {
  assertQueueTarget(config);
  const worker = new Worker<ProbePayload, ProbeResult>(PROBE_QUEUE, processProbe, {
    connection: redisOptions(config, true),
    prefix: config.prefix,
    concurrency: 2,
    maxStalledCount: 1,
    autorun: false,
  });
  worker.on("error", () => onError());
  return worker;
}
