import { defineConfig } from "@playwright/test";
import { fileURLToPath } from "node:url";

const project = (path: string) => fileURLToPath(new URL("../../../" + path, import.meta.url));
const origin = "http://127.0.0.1:8096";
export default defineConfig({
  testDir: "./specs", retries: 0, workers: 1, forbidOnly: true,
  reporter: [["list"], ["json", { outputFile: project("reports/ts9-comercial/results.json") }]],
  webServer: {
    command: "node node_modules/vite/bin/vite.js preview --config e2e/visual/ts9-comercial/vite.config.ts",
    cwd: project(""), url: origin, reuseExistingServer: false,
  },
  outputDir: project("test-results/ts9-comercial"),
  use: {
    browserName: "chromium", baseURL: origin, serviceWorkers: "block", locale: "es-MX",
    timezoneId: "America/Mexico_City", reducedMotion: "reduce", trace: "retain-on-failure",
  },
});
