import { test as setup, expect } from "@playwright/test";
import { ADMIN, PRODUCER, CRON_SECRET, signUp } from "./helpers";

// Creates the two accounts, runs the daily job through the real cron endpoint, and saves
// signed-in sessions for the specs.

setup("cron endpoint rejects requests without the secret", async ({ request }) => {
  expect((await request.get("/api/cron/refresh")).status()).toBe(401);
  expect((await request.get("/api/cron/refresh", { headers: { authorization: "Bearer wrong" } })).status()).toBe(401);
});

setup("daily refresh collects data from every source", async ({ request }) => {
  const res = await request.get("/api/cron/refresh", { headers: { authorization: `Bearer ${CRON_SECRET}` }, timeout: 120_000 });
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  expect(body.refreshed).toBe(5);
  expect(body.detail.failed).toEqual([]);
  // Reddit through the mock Monid: films in the release window, inside the daily call budget
  expect(body.detail.reddit.failed).toBe(0);
  expect(body.detail.reddit.synced).toBeGreaterThanOrEqual(2);
  expect(body.detail.reddit.callsToday).toBeLessThanOrEqual(150);
});

setup("sign up admin and producer", async ({ page, browser }) => {
  await signUp(page, ADMIN);
  await page.context().storageState({ path: "e2e/.auth/admin.json" });

  const ctx = await browser.newContext();
  const p2 = await ctx.newPage();
  await signUp(p2, PRODUCER);
  await ctx.storageState({ path: "e2e/.auth/producer.json" });
  await ctx.close();
});
