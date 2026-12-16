import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/dist/**", "docs/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["packages/runs/workflows/**/*.mjs"],
    languageOptions: { globals: { process: "readonly", setTimeout: "readonly" } },
  },
  {
    files: ["packages/runs/ui/**/*.js"],
    languageOptions: {
      globals: Object.fromEntries(
        ["document", "window", "location", "history", "fetch", "navigator", "setTimeout", "clearTimeout", "setInterval", "EventSource", "URLSearchParams", "FormData", "Node"].map((name) => [name, "readonly"]),
      ),
    },
  },
);
