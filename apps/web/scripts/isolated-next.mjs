import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const webRoot = fileURLToPath(new URL("../", import.meta.url));
const allowed = new Set([
  "PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "COMSPEC", "SYSTEMDRIVE",
  "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH",
  "LOCALAPPDATA", "APPDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMDATA",
  "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS", "OS", "LANG", "LC_ALL", "TZ", "CI",
]);
export function cleanNextEnvironment(source) {
  const result = Object.fromEntries(Object.entries(source).filter(([key, val]) => allowed.has(key.toUpperCase()) && typeof val === "string"));
  return { ...result, NEXT_TELEMETRY_DISABLED: "1" };
}
export function localEnvFileProblems(names) {
  // This synthetic preview deliberately has no frontend dotenv configuration.
  return names.filter(name => /^\.env(?:\.|$)/i.test(name) && name !== ".env.example");
}
export function runNext(args) {
  const allowedCommands = new Set(["dev", "build", "start"]);
  if (args.length !== 1 || !allowedCommands.has(args[0])) throw new Error("Unexpected Next.js command");
  if (localEnvFileProblems(readdirSync(webRoot)).length) throw new Error("Frontend dotenv files are not permitted in Phase 01G-1S; remove or relocate them before running the preview.");
  const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
  const command = args[0] === "build" ? ["build"] : [args[0], "--hostname", "127.0.0.1", "--port", "3000"];
  const result = spawnSync(process.execPath, [next, ...command], { cwd: webRoot, stdio: "inherit", env: cleanNextEnvironment(process.env) });
  if (result.error) throw result.error;
  return result.status ?? 1;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try { process.exitCode = runNext(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
