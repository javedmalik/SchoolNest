import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "**/.turbo/**", "**/.next/**", "**/next-env.d.ts", "**/src/generated/prisma/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ["**/test/*.mjs"], languageOptions: { globals: { fetch: "readonly" } } },
  { files: ["apps/web/src/**/*.{ts,tsx,js,jsx}", "apps/mobile/src/**/*.{ts,tsx,js,jsx}"], rules: { "no-restricted-imports": ["error", { patterns: ["@school-nest/queue", "@school-nest/queue/*", "@school-nest/database", "@school-nest/database/*", "@school-nest/api", "@school-nest/api/*", "@prisma/*", "node:*", "pg", "ioredis", "bullmq"] }] } },
);
