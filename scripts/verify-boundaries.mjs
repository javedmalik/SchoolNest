import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { scanFrontend } from "./frontend-policy.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const sourceExtensions = /\.(?:[cm]?[jt]sx?|css|json|ya?ml|md|sql|txt|sh|ps1|toml|conf)$/i;
const safeExamples = new Set([".env.example", ".env.auth-test.example", ".env.redis-test.example"]);
export function filenameProblem(rel) {
  const parts = rel.replaceAll("\\", "/").split("/");
  const name = parts.at(-1);
  if (/^\.env(?:\.|$)/i.test(name) && !safeExamples.has(name)) return "private dotenv file";
  if (/\.(?:pem|key|p12|pfx|jks|keystore)$/i.test(name) || parts.includes(".redis-local") || /^(?:id_rsa|id_ed25519|id_ecdsa|\.npmrc|\.netrc)$/i.test(name)) return "private credential/config file";
  if (parts.some(p => [".next", ".turbo", "node_modules", ".expo", "dist", "coverage"].includes(p))) return "generated or cache artifact";
  return null;
}
export function secretProblem(text) {
  // High-confidence token shapes. Never print the matching string.
  if (/-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/.test(text)) return "private key marker";
  if (/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,}|AKIA[A-Z0-9]{16}|ASIA[A-Z0-9]{16})\b/.test(text)) return "credential-like token";
  return null;
}
export function exampleProblems(content) {
  const issues = [];
  for (const line of content.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/);
    if (!m) { issues.push("invalid example syntax"); continue; }
    // Examples with credentials must be blank; names without obvious credential
    // suffixes still receive high-confidence token scanning.
    if (/(?:PASSWORD|SECRET|TOKEN|KEY|DATABASE_URL|REDIS_URL|PRIVATE|CREDENTIAL)/i.test(m[1]) && m[2].trim() !== "") issues.push("credential example must be empty");
  }
  return issues;
}
export function scanGitFiles(repo) {
  const paths = new Set(execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {cwd: repo, encoding: "utf8"}).split("\0").filter(Boolean));
  const issues = [];
  for (const rel of paths) {
    const problem = filenameProblem(rel);
    if (problem) { issues.push(`${rel}: ${problem}`); continue; }
    const file = path.resolve(repo, rel);
    if (!fs.existsSync(file)) continue;
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink()) { issues.push(`${rel}: symlink requires review`); continue; }
    if (!stat.isFile()) continue;
    const example = safeExamples.has(path.basename(file));
    if (example || sourceExtensions.test(file)) {
      if (stat.size > 5 * 1024 * 1024) { issues.push(`${rel}: large text file requires review`); continue; }
      const body = fs.readFileSync(file, "utf8");
      const found = secretProblem(body);
      if (found) issues.push(`${rel}: ${found}`);
      if (example) for (const e of exampleProblems(body)) issues.push(`${rel}: ${e}`);
    }
  }
  // Inspect staged version too: a clean working file must not hide a staged secret.
  const staged = execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"], {cwd: repo, encoding: "utf8"}).split("\0").filter(Boolean);
  for (const rel of staged) {
    if (filenameProblem(rel)) continue; // Already reported from the index path list.
    const example = safeExamples.has(path.basename(rel));
    if (!example && !sourceExtensions.test(rel)) continue;
    const body = execFileSync("git", ["show", ":" + rel], {cwd: repo, encoding: "utf8", maxBuffer: 6 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"]});
    const found = secretProblem(body);
    if (found) issues.push(`${rel}: staged ${found}`);
    if (example) for (const e of exampleProblems(body)) issues.push(`${rel}: staged ${e}`);
  }
  return [...new Set(issues)];
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const issues = [...scanFrontend(root), ...scanGitFiles(root)];
  if (issues.length) { console.error(issues.join("\n")); process.exitCode = 1; }
  else console.log("PASS: frontend package/import policy and candidate Git-file secret checks");
}
