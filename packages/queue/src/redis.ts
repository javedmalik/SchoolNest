import { Redis } from "ioredis";
import type { RedisConfig } from "./config.ts";

export function redisOptions(config: RedisConfig, worker: boolean) {
  return {
    host: config.host, port: config.port, password: config.password, db: 0,
    connectTimeout: 1_500, enableReadyCheck: true,
    maxRetriesPerRequest: worker ? null : 1,
    enableOfflineQueue: worker,
    retryStrategy: (times: number) => Math.min(250 * 2 ** Math.min(times, 4), 4_000),
    ...(!worker ? { commandTimeout: 2_000, autoResendUnfulfilledCommands: false } : {}),
  };
}

export function createRedisClient(config: RedisConfig, onError: () => void = () => {}) {
  const client = new Redis(redisOptions(config, false));
  client.on("error", () => onError()); // Never pass driver error text to application logs.
  return client;
}

export function createRedisReadiness(check: () => Promise<boolean>, now = Date.now) {
  let pending: Promise<"up" | "down"> | undefined;
  let last: "up" | "down" = "down";
  let expires = -Infinity;
  return () => {
    if (pending) return pending;
    if (now() < expires) return Promise.resolve(last);
    pending = Promise.resolve().then(check)
      .then((ok): "up" | "down" => ok ? "up" : "down", (): "down" => "down")
      .then(value => { last = value; expires = now() + 2_000; return value; })
      .finally(() => { pending = undefined; });
    return pending;
  };
}

// Narrow synthetic cache foundation. No tenant/PII/business data in Phase 01D.
export function probeCacheKey(config: RedisConfig, probeId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(probeId))
    throw new Error("Invalid cache probe id.");
  return `${config.prefix}:cache:probe:${probeId}`;
}

export function createProbeCache(client: Redis, config: RedisConfig) {
  return {
    put: async (id: string) => { await client.set(probeCacheKey(config, id), "ok", "EX", 30); },
    get: (id: string) => client.get(probeCacheKey(config, id)),
    remove: (id: string) => client.del(probeCacheKey(config, id)),
  };
}
