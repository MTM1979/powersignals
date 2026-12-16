import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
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
  },
});
