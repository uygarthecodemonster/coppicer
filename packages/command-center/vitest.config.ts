import { defineConfig } from "vitest/config";

// The worktree tests run real git in throwaway folders. On Windows each git call takes a noticeable fraction of a
// second, more when turbo runs every package's suite at once, so the default five seconds a test is too tight.
export default defineConfig({ test: { testTimeout: 60_000, hookTimeout: 60_000 } });
