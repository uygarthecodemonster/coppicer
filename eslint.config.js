import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/dist/**", "docs/**", "packages/runs/ui/moon/three.module.min.js"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["packages/runs/{agents,test,ui}/**/*.mjs"],
    languageOptions: { globals: Object.fromEntries(["process", "setTimeout", "clearTimeout", "URL", "Buffer", "console"].map((name) => [name, "readonly"])) },
  },
  {
    files: ["packages/runs/ui/**/*.js"],
    languageOptions: {
      globals: Object.fromEntries(
        ["document", "window", "location", "history", "fetch", "navigator", "setTimeout", "clearTimeout", "setInterval", "EventSource", "URLSearchParams", "FormData", "Node", "CSS", "URL", "performance", "clearInterval", "console"].map((name) => [name, "readonly"]),
      ),
    },
  },
);
