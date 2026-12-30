export const DEV_REDIS_PORT = 6381;
export const TEST_REDIS_PORT = 6382;
export type RedisConfig = {
  environment: "development" | "test";
  host: string;
  port: number;
  password: string;
  prefix: "schoolnest-dev" | "schoolnest-test";
};

// Local-only. No arbitrary Redis URL, DB index, prefix, account or remote host.
export function readRedisConfig(env: NodeJS.ProcessEnv): RedisConfig {
  const environment = env.NODE_ENV ?? "development";
  if (environment !== "development" && environment !== "test")
    throw new Error("Local Redis configuration only.");
  const host = env.SCHOOLNEST_REDIS_HOST ?? "127.0.0.1";
  const rawPort = env.SCHOOLNEST_REDIS_PORT ?? String(environment === "test" ? TEST_REDIS_PORT : DEV_REDIS_PORT);
  const password = env.SCHOOLNEST_REDIS_PASSWORD;
  if (!["127.0.0.1", "localhost", "::1"].includes(host))
    throw new Error("Invalid SCHOOLNEST_REDIS_HOST.");
  if (!/^\d{1,5}$/.test(rawPort) || Number(rawPort) < 1 || Number(rawPort) > 65535)
    throw new Error("Invalid SCHOOLNEST_REDIS_PORT.");
  const port = Number(rawPort);
  if (environment === "test" ? port !== TEST_REDIS_PORT : port === TEST_REDIS_PORT || port === 6379)
    throw new Error("Redis environment port mismatch.");
  if (!password || !/^[a-f0-9]{64}$/.test(password))
    throw new Error("SCHOOLNEST_REDIS_PASSWORD must be a generated 64-character lowercase hex secret.");
  return { environment, host, port, password, prefix: environment === "test" ? "schoolnest-test" : "schoolnest-dev" };
}
