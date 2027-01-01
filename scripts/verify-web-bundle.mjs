import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { secretProblem } from "./verify-boundaries.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
export function bundleProblem(text) {
  return secretProblem(text) ?? (/\b(?:SCHOOLNEST_(?:DB|REDIS|AUTH_TEST)_[A-Z0-9_]+|SCHOOLNEST_(?:DEV|TEST)_(?:APP|MIGRATOR)_PASSWORD)\b|@prisma\/(?:client|adapter-pg)|@school-nest\/queue/.test(text) ? "backend marker in public artifact" : null);
}
export function scanBundle(web) {
  const build = path.join(web, ".next");
  if (!fs.existsSync(path.join(build, "BUILD_ID"))) throw new Error("Fresh production build required before bundle scan");
  const issues = [];
  let count = 0;
  function walk(dir, pattern) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) { issues.push("Unexpected bundle symlink"); continue; }
      if (entry.isDirectory()) walk(file, pattern);
      else if (pattern.test(file)) {
        count++;
        const problem = bundleProblem(fs.readFileSync(file, "utf8"));
        if (problem) issues.push(`${path.relative(web, file)}: ${problem}`);
      }
    }
  }
  walk(path.join(build, "static"), /\.(?:js|css|map|json)$/i);
  walk(path.join(build, "server", "app"), /\.(?:html|rsc|txt|body|meta)$/i);
  walk(path.join(web, "public"), /\.(?:js|css|map|html|json|txt|svg)$/i);
  if (!count) issues.push("No browser-facing build artifacts found");
  return { issues, count };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const { issues, count } = scanBundle(path.join(root, "apps/web"));
  if (issues.length) { console.error(issues.join("\n")); process.exitCode = 1; }
  else console.log(`PASS: ${count} browser-facing build artifacts checked for backend markers and credential patterns`);
}
