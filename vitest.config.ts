import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  oxc: {
    jsx: {
      importSource: "react",
      runtime: "automatic"
    }
  },
  test: {
    environment: "jsdom",
    reporters: process.env.PORTFOLIO_PREFLIGHT_REPORT === "json" ? [["json", { stdout: true }]] : configDefaults.reporters,
    exclude: [...configDefaults.exclude, "tests/e2e/**", "scripts/release/**/*.browser.spec.ts", "infra/tests/**"],
    fileParallelism: false,
    globals: true,
    maxWorkers: 1,
    pool: "forks",
    setupFiles: "./vitest.setup.ts"
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url))
    }
  }
});
