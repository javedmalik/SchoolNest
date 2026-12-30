export type LocalDatabaseConfig = {
  host: string;
  port: number;
  database: "schoolnest_dev" | "schoolnest_test";
  user: "schoolnest_dev_app" | "schoolnest_test_app";
  password: string;
};

export function readLocalDatabaseConfig(env: NodeJS.ProcessEnv): LocalDatabaseConfig {
  const environment = env.NODE_ENV ?? "development";
  if (environment !== "development" && environment !== "test")
    throw new Error("Phase 01C database runtime is local-only; production deployment is not configured.");
  const host = env.SCHOOLNEST_DB_HOST ?? "localhost";
  const port = env.SCHOOLNEST_DB_PORT ?? "5432";
  const password = env.SCHOOLNEST_DB_PASSWORD;
  if (!["localhost", "127.0.0.1", "::1"].includes(host))
    throw new Error("Invalid local database configuration: SCHOOLNEST_DB_HOST");
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535)
    throw new Error("Invalid local database configuration: SCHOOLNEST_DB_PORT");
  if (!password?.trim()) throw new Error("Missing SCHOOLNEST_DB_PASSWORD in API environment.");
  return {
    host, port: Number(port), password,
    database: environment === "test" ? "schoolnest_test" : "schoolnest_dev",
    user: environment === "test" ? "schoolnest_test_app" : "schoolnest_dev_app",
  };
}
