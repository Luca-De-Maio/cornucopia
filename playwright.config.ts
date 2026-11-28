import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  workers: 1,
  // El reporte JSON es la evidencia de ejecución que lee `npm run trazabilidad`.
  reporter: [["list"], ["json", { outputFile: "reports/playwright.json" }]],
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [
    // Todo archivo *.spec.ts corre en algún proyecto: los de navegador se llaman *.e2e.spec.ts (o flow.spec.ts),
    // el resto corre sin navegador. Así un test nuevo no puede quedar afuera por no estar en una lista.
    { name: "node", testIgnore: [/\.e2e\.spec\.ts$/, /flow\.spec\.ts$/] },
    { name: "mobile", testMatch: [/\.e2e\.spec\.ts$/, /flow\.spec\.ts$/], use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    // Base de test nueva en cada corrida.
    command: `rm -f data/test.db data/test.db-* && next dev -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { DB_PATH: "data/test.db", ADMIN_PASSWORD: "test-clave", CRON_SECRET: "test-cron-secreto-0123", NEXT_TELEMETRY_DISABLED: "1" },
  },
});
