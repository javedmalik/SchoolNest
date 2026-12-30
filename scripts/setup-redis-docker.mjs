import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../.redis-local/", import.meta.url));
try {
  // Exclusive creation; never rotate credentials or overwrite an existing setup implicitly.
  mkdirSync(root, { mode: 0o700 });
  for (const [target,port,memory] of [["dev",6381,"128mb"],["test",6382,"64mb"]]) {
    const password = randomBytes(32).toString("hex");
    const conf = [
      "bind 0.0.0.0", // container only; Compose publishes exclusively to host loopback
      "protected-mode yes", "port "+port, "databases 1",
      "requirepass "+password, "maxmemory "+memory, "maxmemory-policy noeviction",
      "appendonly yes", "appendfsync everysec", 'save ""',
      "dir /data", "daemonize no", 'logfile ""', "",
    ].join("\n");
    writeFileSync(path.join(root,target+".conf"), conf, { mode:0o600, flag:"wx" });
    writeFileSync(path.join(root,target+".password"), password+"\n", { mode:0o600, flag:"wx" });
  }
  console.log("PASS: private local Redis configurations created. No containers started.");
} catch {
  console.error("FAIL: configuration creation stopped. Existing .redis-local is never overwritten; inspect it locally before proceeding.");
  process.exitCode = 1;
}
