import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const command = process.argv[2];
if (!["generate", "validate"].includes(command)) process.exit(1);
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(PG|SCHOOLNEST_|DATABASE_URL|DIRECT_URL|SHADOW_DATABASE_URL|PRISMA_)/i.test(key)));
Object.assign(env, { CHECKPOINT_DISABLE: "1", PRISMA_HIDE_UPDATE_MESSAGE: "1" });
const cli = fileURLToPath(new URL("../node_modules/prisma/build/index.js", import.meta.url));
const r = spawnSync(process.execPath, [cli, command], { env, stdio: "inherit", windowsHide: true, timeout: 120_000 });
process.exitCode = r.status ?? 1;
