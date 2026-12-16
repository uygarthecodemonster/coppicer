import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/dist/**", "docs/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["packages/runs/{agents,test,workflows}/**/*.mjs"],
    languageOptions: { globals: Object.fromEntries(["process", "setTimeout", "clearTimeout", "URL", "Buffer"].map((name) => [name, "readonly"])) },
  },
  {
    files: ["packages/runs/ui/**/*.js"],
    languageOptions: {
      globals: Object.fromEntries(
        ["document", "window", "location", "history", "fetch", "navigator", "setTimeout", "clearTimeout", "setInterval", "EventSource", "URLSearchParams", "FormData", "Node", "CSS", "URL", "performance", "clearInterval"].map((name) => [name, "readonly"]),
      ),
    },
  },
);
