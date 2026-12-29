import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

export default tseslint.config(
  { ignores: ["dist", ".output", ".tanstack", "node_modules", "src/routeTree.gen.ts"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // demonstração: roda direto no Node
    files: ["demo/**/*.mjs"],
    languageOptions: {
      globals: Object.fromEntries(
        ["URL", "process", "fetch", "console", "setInterval"].map((g) => [g, "readonly"]),
      ),
    },
  },
  {
    files: ["**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
);
