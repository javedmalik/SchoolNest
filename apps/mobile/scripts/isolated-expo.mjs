import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath, URL } from "node:url";
import { resolve } from "node:path";
import process from "node:process";
import console from "node:console";

const root = fileURLToPath(new URL("../", import.meta.url));

const allowed = new Set([
  "PATH",
  "PATHEXT",
  "SYSTEMROOT",
  "WINDIR",
  "COMSPEC",
  "SYSTEMDRIVE",
  "TEMP",
  "TMP",
  "TMPDIR",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "LOCALAPPDATA",
  "APPDATA",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "PROGRAMDATA",
  "PROCESSOR_ARCHITECTURE",
  "NUMBER_OF_PROCESSORS",
  "OS",
  "LANG",
  "LC_ALL",
  "TZ",
  "CI",
  "ANDROID_HOME",
  "ANDROID_SDK_ROOT",
  "JAVA_HOME",
]);

export function cleanExpoEnvironment(source) {
  return {
    ...Object.fromEntries(
      Object.entries(source).filter(
        ([key, value]) =>
          allowed.has(key.toUpperCase()) && typeof value === "string",
      ),
    ),

    EXPO_NO_DOTENV: "1",
    EXPO_NO_TELEMETRY: "1",
  };
}

export function runExpo(args) {
  if (args.length !== 1 || !["dev", "build"].includes(args[0])) {
    throw new Error("Unexpected Expo command.");
  }

  if (readdirSync(root).some((name) => /^\.env(?:\.|$)/i.test(name))) {
    throw new Error("Mobile dotenv files are not supported.");
  }

  const cli = createRequire(import.meta.url).resolve("expo/bin/cli");

  const cmd =
    args[0] === "dev"
      ? ["start", "--lan", "--clear"]
      : [
          "export",
          "--platform",
          "android",
          "--no-bytecode",
          "--max-workers",
          "2",
          "--output-dir",
          "dist",
        ];

  const result = spawnSync(process.execPath, [cli, ...cmd], {
    cwd: root,
    stdio: "inherit",
    env: cleanExpoEnvironment(process.env),
  });

  if (result.error) {
    throw result.error;
  }

  return result.status ?? 1;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  try {
    process.exitCode = runExpo(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
