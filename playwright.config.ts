import { defineConfig, devices } from "@playwright/test";

// End-to-end tests run the production build against a real Postgres and the local mock APIs
// (scripts/mock-apis.mjs), so every data source (TMDB, YouTube, Wikipedia, Instagram, Claude)
// goes through the same code paths as in production, with fictional data.
//
//   E2E_DATABASE_URL=postgres://user:pass@localhost:5432/moviepulse_e2e npm run test:e2e
//
// The database is wiped and migrated at the start of every run: never point it at real data.

const PORT = Number(process.env.E2E_PORT ?? 3100);
const MOCK = "http://localhost:4010";
export const BASE_URL = `http://localhost:${PORT}`;

export const e2eEnv: Record<string, string> = {
  DATABASE_URL: process.env.E2E_DATABASE_URL ?? "postgres://mp:mp@localhost:5432/moviepulse_e2e",
  APP_URL: BASE_URL,
  ADMIN_EMAILS: "admin@moviepulse.test",
  CRON_SECRET: "e2e-cron-secret-0123456789abcdef",
  TOKEN_ENCRYPTION_KEY: "e2e-token-key-0123456789abcdef0123456789",
  TMDB_API_KEY: "mock", YOUTUBE_API_KEY: "mock", ANTHROPIC_API_KEY: "mock",
  TRENDS_ENABLED: "false",
  TMDB_BASE_URL: `${MOCK}/tmdb`, YOUTUBE_BASE_URL: `${MOCK}/youtube`, ANTHROPIC_BASE_URL: `${MOCK}/anthropic`,
  WIKIDATA_BASE_URL: `${MOCK}/wikidata`, WIKIMEDIA_BASE_URL: `${MOCK}/wikimedia`,
  INSTAGRAM_APP_ID: "mock-app", INSTAGRAM_APP_SECRET: "mock-secret",
  INSTAGRAM_GRAPH_URL: `${MOCK}/instagram/graph`,
  INSTAGRAM_OAUTH_URL: `${MOCK}/instagram/oauth/authorize`,
  INSTAGRAM_TOKEN_URL: `${MOCK}/instagram/oauth/access_token`,
  MONID_ENABLED: "true", MONID_API_KEY: "monid_test_key", MONID_BASE_URL: `${MOCK}/monid`,
};

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1, // one shared database; specs build on the setup project's state
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"], ["html", { open: "never" }]],
  globalSetup: "./e2e/global-setup.ts",
  use: { baseURL: BASE_URL, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "setup", testMatch: /.*\.setup\.ts/ },
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, dependencies: ["setup"], testIgnore: /mobile\.spec\.ts/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, dependencies: ["setup"], testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: [
    { command: "node scripts/mock-apis.mjs", url: `${MOCK}/tmdb/discover/movie`, reuseExistingServer: !process.env.CI, env: { MOCK_PORT: "4010" } },
    {
      command: `npm run build && npx next start -p ${PORT}`,
      url: `${BASE_URL}/login`,
      reuseExistingServer: !process.env.CI,
      timeout: 300_000,
      env: { ...e2eEnv, NODE_ENV: "production" },
    },
  ],
});
