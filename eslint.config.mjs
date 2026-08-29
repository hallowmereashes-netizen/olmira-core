import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/*.d.ts", "sbom.cdx.json"] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
);
