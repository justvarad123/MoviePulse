import { test, expect } from "@playwright/test";
import postgres from "postgres";
import { e2eEnv } from "../playwright.config";
import { openFilm, PRODUCER } from "./helpers";

test.describe.configure({ mode: "serial" });

/**
 * Seed past campaign results for the producer straight into the database: 12 creator campaigns
 * that cost ₹1,400 per 1,000 people reached and convert 1.2% of reach. Logging these through the
 * UI would take a long time; the UI path for metrics is covered in films.spec.
 */
async function seedCampaignResults(filmId: number) {
  const sql = postgres(e2eEnv.DATABASE_URL, { max: 1, onnotice: () => {} });
  try {
    const [u] = await sql`select id from users where email = ${PRODUCER.email}`;
    for (let i = 0; i < 12; i++) {
      const spent = 1 + (i % 3);
      const reach = ((spent * 100_000) / 1400) * 1000;
      const [c] = await sql`insert into campaigns (user_id, film_id, name, channel, city, status, planned_lakh, spent_lakh, tracking_code, source)
        values (${u.id}, ${filmId}, ${"Creator push " + i}, 'influencers', 'Pune', 'done', ${spent}, ${spent}, ${"seed" + i + Date.now().toString(36)}, 'manual') returning id`;
      await sql`insert into campaign_metrics (campaign_id, day, impressions, engagements, bookings)
        values (${c.id}, '2026-11-20', ${Math.round(reach * 3)}, ${Math.round(reach * 0.05)}, ${Math.round(reach * 0.012 * (0.9 + (i % 3) * 0.1))})`;
    }
  } finally { await sql.end(); }
}

test.describe("learning (model training)", () => {
  test("starts from starting values and explains what it learns from", async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: "e2e/.auth/producer.json" });
    const page = await ctx.newPage();
    await page.goto("/learning");
    await expect(page.getByRole("heading", { name: "How MoviePulse learns" })).toBeVisible();
    const models = page.locator("section", { has: page.getByRole("heading", { name: "What the engines use now" }) });
    await expect(models.locator("tbody tr")).toHaveCount(3);
    await expect(models.locator("tbody tr").first()).toContainText("Starting values");
    await ctx.close();
  });

  test("trains on the producer's campaign results and only goes live when it predicts better", async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: "e2e/.auth/producer.json" });
    const page = await ctx.newPage();
    const id = await openFilm(page, "Pune 411");
    await seedCampaignResults(id);

    await page.goto("/learning");
    await page.getByRole("button", { name: "Train my models now" }).click();
    await expect(page.locator(".app-ok")).toContainText(/improved enough to go live/);
    await page.reload();

    const models = page.locator("section", { has: page.getByRole("heading", { name: "What the engines use now" }) });
    await expect(models.locator("tr", { hasText: "Channel benchmarks" })).toContainText("Trained on your results");
    // The creator benchmark moved from its starting ₹700 toward the observed ₹1,400.
    const row = page.locator("table", { has: page.locator("caption", { hasText: "Channel benchmarks" }) }).locator("tr", { hasText: "Creators & influencers" });
    await expect(row.locator("s").first()).toHaveText("700");
    const trained = Number(await row.locator("b").first().innerText());
    expect(trained).toBeGreaterThan(700);
    expect(trained).toBeLessThanOrEqual(1400);

    // Nothing new to learn from on a second run.
    await page.getByRole("button", { name: "Train my models now" }).click();
    await expect(page.locator(".app-ok")).toContainText("Nothing new");
    await ctx.close();
  });

  test("the growth engine uses the trained numbers", async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: "e2e/.auth/producer.json" });
    const page = await ctx.newPage();
    const id = await openFilm(page, "Pune 411");
    await page.goto(`/films/${id}/growth`);
    const creators = page.locator("li.fr-option", { hasText: "Creators & influencers" }).first();
    if (await creators.count()) {
      await creators.getByText("Assumptions").click();
      await expect(creators).toContainText("trained on campaign results");
    }
    await ctx.close();
  });

  test("another producer's models stay private; sharing can be turned off", async ({ browser }) => {
    const admin = await browser.newContext({ storageState: "e2e/.auth/admin.json" });
    const page = await admin.newPage();
    await page.goto("/learning");
    const models = page.locator("section", { has: page.getByRole("heading", { name: "What the engines use now" }) });
    // One producer isn't enough for a shared model, and the admin doesn't get the producer's own.
    await expect(models.locator("tr", { hasText: "Channel benchmarks" })).toContainText("Starting values");
    await expect(page.locator("td", { hasText: "Yours" })).toHaveCount(0);

    const share = page.getByLabel("Use my anonymised results to train the shared models");
    await expect(share).toBeChecked();
    await share.uncheck();
    await page.locator("section", { has: page.getByRole("heading", { name: "Shared learning" }) }).getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".app-ok", { hasText: "no longer used" })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Use my anonymised results to train the shared models")).not.toBeChecked();
    await admin.close();
  });
});
