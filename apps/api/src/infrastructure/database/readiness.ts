export type DatabaseStatus = "up" | "down" | "not_configured";

// Coalesce concurrent probes and cache for two seconds to protect the connection pool.
// A failed probe never leaks database errors or credentials to the health endpoint.
export function createDatabaseReadiness(check: () => Promise<boolean>, now = Date.now) {
  let pending: Promise<DatabaseStatus> | undefined;
  let last: DatabaseStatus = "down";
  let expires = -Infinity;
  return function status(): Promise<DatabaseStatus> {
    if (pending) return pending;
    if (now() < expires) return Promise.resolve(last);
    pending = Promise.resolve().then(check)
      .then((ok): DatabaseStatus => ok ? "up" : "down", (): DatabaseStatus => "down")
      .then((value) => { last = value; expires = now() + 2_000; return value; })
      .finally(() => { pending = undefined; });
    return pending;
  };
}
