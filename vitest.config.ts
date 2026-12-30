import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // Do not let a developer's local .env (for example a configured live engine
  // URL) leak into unit tests. Tests stub VITE_* values explicitly.
  envDir: "./tests/fixtures/empty-env",
  test: {
    environment: "jsdom",
    setupFiles: ["./src/__tests__/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}", "tests/**/*.test.js"],
    restoreMocks: true,
    css: false,
    // One worker keeps the suite stable on slow Windows filesystems. Vitest
    // still isolates modules and the DOM per test file.
    pool: "threads",
    maxWorkers: 1,
    fileParallelism: false,
    coverage: {
      provider: "v8",
      reporter: ["text"],
      thresholds: {
        statements: 80,
        branches: 80,
        functions: 80,
        lines: 80,
      },
    },
  },
});
