import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

// Deny by default. New packages and shared workspaces require an explicit review.
export const policies = {
  "apps/web": {
    runtime: ["next", "react", "react-dom", "@tabler/icons-react", "@fontsource-variable/plus-jakarta-sans", "@school-nest/design-tokens"],
    dev: ["@tailwindcss/postcss", "@types/node", "@types/react", "@types/react-dom", "postcss", "tailwindcss"],
    imports: ["next", "react", "react-dom", "@tabler/icons-react", "@fontsource-variable/plus-jakarta-sans", "@school-nest/design-tokens", "tailwindcss"],
  },
  // Native SDK packages only; no backend modules or credentials.
  "apps/mobile": { runtime: ["expo","expo-font","@expo-google-fonts/plus-jakarta-sans","react","react-native","react-native-safe-area-context","react-dom"], dev: ["@types/react","typescript"], imports: ["expo","expo-font","@expo-google-fonts/plus-jakarta-sans","react","react-native","react-native-safe-area-context"] },
  "packages/design-tokens": { runtime: [], dev: [], imports: [] },
  "packages/contracts": { runtime: [], dev: [], imports: [] },
  "packages/ui-web": { runtime: [], dev: [], imports: [] },
  "packages/ui-mobile": { runtime: [], dev: [], imports: [] },
};
const types = /\.(?:[cm]?[jt]sx?)$/i;
const skip = new Set(["node_modules", ".next", ".expo", ".turbo", "dist", "coverage", ".git", "test", "tests", "scripts"]);
function packageName(s) { return s.startsWith("@") ? s.split("/").slice(0, 2).join("/") : s.split("/")[0]; }
function inside(base, target) {
  const rel = path.relative(base, target);
  return rel === "" || (!rel.startsWith(".." + path.sep) && rel !== ".." && !path.isAbsolute(rel));
}
export function importProblem(base, file, specifier, imports) {
  if (typeof specifier !== "string" || !specifier || /[\\\x00-\x1f?#]/.test(specifier)) return "invalid or nonliteral import";
  if (specifier.startsWith(".")) {
    const target = path.resolve(path.dirname(file), specifier);
    if (!inside(base, target)) return "relative import crosses application boundary";
    if (path.relative(base, target).split(path.sep).some(p => skip.has(p) || p.startsWith(".env"))) return "relative import targets private or build-only path";
    return null;
  }
  if (!imports.includes(packageName(specifier))) return "package not approved for frontend";
  // Only the declared CSS export of the public token package.
  if (packageName(specifier) === "@school-nest/design-tokens" && specifier !== "@school-nest/design-tokens/tokens.css") return "unapproved workspace package export";
  return null;
}
export function sourceProblems(base, file, source, imports) {
  const errors = [];
  const add = (spec) => { const error = importProblem(base, file, spec, imports); if (error) errors.push(error); };
  if (file.endsWith(".css")) {
    // CSS dependencies and Tailwind source directives also cross build boundaries.
    for (const m of source.matchAll(/@(?:import|reference)\s+([^;]+);/g)) {
      const v = m[1].match(/^\s*["']([^"']+)["']/);
      if (!v) errors.push("nonliteral CSS import"); else {
        add(v[1]);
        if (v[1] === "tailwindcss" && !/source\(none\)/.test(m[1])) errors.push("Tailwind automatic source discovery must be disabled");
        if (/source\(/.test(m[1]) && !/source\(none\)\s*$/.test(m[1])) errors.push("unapproved Tailwind import source");
      }
    }
    for (const m of source.matchAll(/@source\s+([^;]+);/g)) {
      const v = m[1].match(/^\s*["']([^"']+)["']\s*$/);
      if (!v || !v[1].startsWith(".")) errors.push("unapproved Tailwind source directive");
      else add(v[1]);
    }
    if (/@(?:plugin|config)\b/.test(source)) errors.push("CSS plugin/config requires review");
    for (const m of source.matchAll(/url\(\s*(?:["']([^"']+)["']|([^\s)]+))\s*\)/g)) {
      const asset = m[1] ?? m[2];
      if (!asset.startsWith(".")) errors.push("CSS asset URL requires review");
      else add(asset);
    }
    return errors;
  }
  if (!types.test(file)) return errors;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const read = node => node && (ts.isStringLiteralLike(node)) ? node.text : undefined;
  const visit = node => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) add(read(node.moduleSpecifier));
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      add(read(node.moduleReference.expression));
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(read(node.argument.literal));
    } else if (ts.isCallExpression(node)) {
      const e = node.expression;
      if (e.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(e) && e.text === "require")) add(read(node.arguments[0]));
    }
    // The foundation preview has no environment configuration in executable source.
    // A reviewed public configuration module will be added with API integration.
    if (ts.isIdentifier(node) && node.text === "process") {
      // Only the exact compile-time NODE_ENV guard of the local test route is allowed.
      // No arbitrary process.env access, destructuring, bracket syntax or client config.
      const p=node.parent, gp=p?.parent;
      const localTestGuard=path.relative(base,file).replaceAll(path.sep,"/")==="src/app/api/session/route.ts" &&
        path.basename(base)==="web" && p && ts.isPropertyAccessExpression(p) && p.expression===node && p.name.text==="env" &&
        gp && ts.isPropertyAccessExpression(gp) && gp.expression===p && gp.name.text==="NODE_ENV";
      if(!localTestGuard) errors.push("process access is not approved in frontend source");
    }
    if (ts.isIdentifier(node) && ["eval", "Function", "createRequire"].includes(node.text)) errors.push("dynamic code/module loader requires review");
    ts.forEachChild(node, visit);
  };
  visit(tree);
  for (const ref of [...tree.referencedFiles, ...tree.typeReferenceDirectives]) add(ref.fileName);
  return [...new Set(errors)];
}
export function manifestProblems(manifest, policy) {
  const errors = [];
  if (manifest.private !== true) errors.push("workspace must remain private");
  for (const [section, allowed] of [["dependencies", policy.runtime], ["devDependencies", policy.dev], ["optionalDependencies", []], ["peerDependencies", []]]) {
    for (const [name, version] of Object.entries(manifest[section] ?? {})) {
      if (!allowed.includes(name)) errors.push(`unapproved ${section}: ${name}`);
      if (typeof version !== "string" || !(version === "workspace:*" && name.startsWith("@school-nest/")) && !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)) errors.push(`dependency must use pinned version or approved workspace protocol: ${name}`);
    }
  }
  return errors;
}
export function scanFrontend(root) {
  const errors = [];
  for (const [dir, policy] of Object.entries(policies)) {
    const base = path.resolve(root, dir);
    if (!fs.existsSync(base)) continue;
    if (fs.lstatSync(base).isSymbolicLink()) { errors.push(`${dir}: workspace symlink requires review`); continue; }
    const walk = folder => {
      for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const file = path.join(folder, entry.name);
        const rel = path.relative(root, file);
        if (skip.has(entry.name) || entry.name === "next-env.d.ts") continue;
        if (entry.isSymbolicLink()) { errors.push(`${rel}: symlink requires review`); continue; }
        if (entry.isDirectory()) { walk(file); continue; }
        if (entry.isFile() && (types.test(file) || file.endsWith(".css"))) {
          // Tooling entrypoints are separately reviewed and are not browser source.
          if (folder === base && ["next.config.ts", "postcss.config.mjs"].includes(entry.name)) continue;
          for (const problem of sourceProblems(base, file, fs.readFileSync(file, "utf8"), policy.imports)) errors.push(`${rel}: ${problem}`);
        }
      }
    };
    const manifest = path.join(base, "package.json");
    if (fs.existsSync(manifest)) {
      for (const problem of manifestProblems(JSON.parse(fs.readFileSync(manifest, "utf8")), policy)) errors.push(`${dir}/package.json: ${problem}`);
    }
    walk(base);
  }
  return errors;
}
