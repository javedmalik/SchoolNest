import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "**/.turbo/**", "**/src/generated/prisma/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ["**/test/*.mjs"], languageOptions: { globals: { fetch: "readonly" } } },
);
