import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: [{ find: /^@\//, replacement: `${resolve(".")}/` }],
  },
  test: {
    globalSetup: ["@get-bb/plugin-sdk/testing/vitest-global-setup"],
    setupFiles: ["./tracker/vitest.setup.ts"],
    include: ["test/**/*.test.{ts,tsx}", "tracker/**/*.test.{ts,tsx}"],
    exclude: ["node_modules/**", "dist/**"],
    testTimeout: 20_000,
  },
});
