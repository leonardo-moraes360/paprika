import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    testTimeout: 30_000,
    expect: { poll: { timeout: 8_000 } },
    maxWorkers: process.env.CI ? 2 : undefined,
  },
});
