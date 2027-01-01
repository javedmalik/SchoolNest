import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { importProblem, sourceProblems, manifestProblems, policies } from "./frontend-policy.mjs";
import { filenameProblem, exampleProblems, secretProblem, scanGitFiles } from "./verify-boundaries.mjs";
import { bundleProblem } from "./verify-web-bundle.mjs";
import { cleanNextEnvironment, localEnvFileProblems } from "../apps/web/scripts/isolated-next.mjs";
const base = path.resolve("apps/web");
const file = path.join(base,"src/app/page.tsx");
const allowed = policies["apps/web"].imports;
test("approved UI and local imports succeed", () => {
  for (const s of ["react", "@tabler/icons-react", "../components/ui", "@school-nest/design-tokens/tokens.css"]) assert.equal(importProblem(base,file,s,allowed),null);
});
test("private packages, builtins, unapproved dependencies and traversal fail", () => {
  for (const s of ["@school-nest/queue","@prisma/client","node:fs","pg","../../../../apps/api/src/server","../../.env","@school-nest/design-tokens/private","react\\x","/etc/passwd","https://example.test"]) assert.ok(importProblem(base,file,s,allowed),s);
});
test("all common TypeScript import and export forms are checked", () => {
  for (const code of ['import x from "@prisma/client"','export * from "pg"','type X = import("node:fs").Stats','const x = import(name)','const x = require("node:fs")','import x = require("pg")']) assert.ok(sourceProblems(base,file,code,allowed).length, code);
});
test("preview cannot directly read process environment or use dynamic loaders", () => {
  for (const code of ['const x = process.env.X','const x = globalThis.process','eval("x")','const x = Function("return 1")']) assert.ok(sourceProblems(base,file,code,allowed).length);
});
test("CSS imports and Tailwind cross-boundary source directives are checked", () => {
  const css = path.join(base,"src/app/globals.css");
  assert.equal(sourceProblems(base,css,'@import "tailwindcss" source(none); @source "..";',allowed).length,0);
  assert.ok(sourceProblems(base,css,'@import "../../../../apps/api/private.css";',allowed).length);
  assert.ok(sourceProblems(base,css,'@source "../../../../";',allowed).length);
  assert.ok(sourceProblems(base,css,'@import "tailwindcss";',allowed).length);
  assert.ok(sourceProblems(base,css,'@import "tailwindcss" source("../../../../");',allowed).length);
});
test("manifest allowlist rejects unapproved dependency including dev and optional", () => {
  assert.equal(manifestProblems({private:true,dependencies:{react:"19.3.1"}},policies["apps/web"]).length,0);
  assert.ok(manifestProblems({private:true,devDependencies:{"@prisma/client":"1.0.0"}},policies["apps/web"]).length);
  assert.ok(manifestProblems({private:true,optionalDependencies:{pg:"1.0.0"}},policies["apps/web"]).length);
  assert.ok(manifestProblems({private:true,dependencies:{react:"^19.3.1"}},policies["apps/web"]).length);
});
test("dotenv and private artifacts are rejected, empty examples permitted", () => {
  for (const f of ["apps/web/.env.local","apps/api/.env","cert.pem",".redis-local/test.password","apps/web/.next/static/x.js","apps/web/.npmrc"]) assert.ok(filenameProblem(f));
  assert.equal(filenameProblem("apps/api/.env.example"),null);
  assert.deepEqual(exampleProblems("SCHOOLNEST_DB_PASSWORD=\nNODE_ENV=development"),[]);
  assert.ok(exampleProblems("SCHOOLNEST_DB_PASSWORD=demo-value").length);
});
test("secret detection emits a reason rather than matched content", () => {
  const synthetic = "gh"+"p_"+"a".repeat(36);
  assert.equal(secretProblem(synthetic),"credential-like token");
  assert.equal(secretProblem("ordinary preview content"),null);
});
test("web child environment strips backend and unrelated secrets, preserving Windows paths", () => {
  const result = cleanNextEnvironment({Path:"C:/Windows",SystemRoot:"C:/Windows",SCHOOLNEST_DB_PASSWORD:"synthetic",DATABASE_URL:"synthetic",NEXT_PUBLIC_API_SECRET:"synthetic",GITHUB_TOKEN:"synthetic",NODE_OPTIONS:"--require unsafe"});
  assert.deepEqual(result,{Path:"C:/Windows",SystemRoot:"C:/Windows",NEXT_TELEMETRY_DISABLED:"1"});
  assert.deepEqual(localEnvFileProblems([".env.example",".env.local",".env.production","README.md"]),[".env.local",".env.production"]);
});
test("public bundle rejects backend markers and permits synthetic preview", () => {
  assert.ok(bundleProblem("SCHOOLNEST_DB_PASSWORD"));
  assert.ok(bundleProblem("@prisma/client"));
  assert.equal(bundleProblem("Design preview · synthetic data only"),null);
});

test("staged synthetic credential cannot be hidden by clean working copy", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sn-security-"));
  try {
    execFileSync("git", ["init", "-q"], {cwd: dir});
    fs.writeFileSync(path.join(dir, "example.txt"), "gh"+"p_"+"a".repeat(36));
    execFileSync("git", ["add", "example.txt"], {cwd: dir});
    fs.writeFileSync(path.join(dir, "example.txt"), "clean");
    assert.ok(scanGitFiles(dir).some(message => message.includes("staged credential-like token")));
  } finally { fs.rmSync(dir, {recursive:true,force:true}); }
});

test("only the local test gateway may inspect compile-time NODE_ENV",()=>{
 const gateway=path.join(base,"src/app/api/session/route.ts");
 assert.equal(sourceProblems(base,gateway,'if(process.env.NODE_ENV!=="development") return;',allowed).length,0);
 assert.ok(sourceProblems(base,gateway,'const x=process.env.SCHOOLNEST_DB_PASSWORD',allowed).length);
 assert.ok(sourceProblems(base,file,'const x=process.env.NODE_ENV',allowed).length);
});
