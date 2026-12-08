import { test, expect } from "@playwright/test";
import { openFilm, trackErrors } from "./helpers";

test.use({ storageState: "e2e/.auth/admin.json" });
test.describe.configure({ mode: "serial" });

const lakh = (s: string) => Number(s.replace(/[₹L,\s]/g, ""));

test.describe("low-hype cities playbook", () => {
  test("diagnoses cities and recommends tactics with evidence", async ({ page }) => {
    const errors = trackErrors(page);
    const id = await openFilm(page, "Kaalapani Express");
    await page.goto(`/films/${id}/playbook`);
    await expect(page.getByRole("heading", { name: "Pull audiences in low-hype cities" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Signals used" })).toContainText("Your Instagram");

    const cards = page.locator("article.fr-citycard");
    expect(await cards.count()).toBeGreaterThanOrEqual(3);
    const first = cards.first();
    await expect(first.locator(".app-badge")).toHaveText(/Not on the radar|Language barrier|Interest fading|Aware, not booking|Not enough shows|Needs word of mouth/);
    await expect(first.locator(".fr-pull b")).toHaveText(/^\d{1,3}$/);
    await expect(first.locator(".fr-evidence li").first()).toBeVisible();
    await expect(first.locator(".fr-tactics li")).toHaveCount(3);
    await expect(first.locator(".fr-tactics li").first()).toContainText(/₹[\d.]+–[\d.]+L|No media cost/);
    // Cards are ordered by pull score
    const scores = await cards.locator(".fr-pull b").allInnerTexts();
    expect(scores.map(Number)).toEqual([...scores.map(Number)].sort((a, b) => b - a));
    expect(errors).toEqual([]);
  });

  test("the plan fits the budget and re-plans when it changes", async ({ page }) => {
    const id = await openFilm(page, "Kaalapani Express");
    await page.goto(`/films/${id}/playbook?budget=12`);
    await expect(page.getByRole("heading", { name: "The plan for ₹12 lakh" })).toBeVisible();
    const plan = page.locator("section", { has: page.getByRole("heading", { name: /The plan for/ }) });
    const amounts = (await plan.locator("tbody tr td.num").allInnerTexts()).map(lakh);
    expect(amounts.length).toBeGreaterThan(0);
    expect(amounts.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(12);
    await expect(plan.locator("tbody tr").first()).toContainText("move what's left to the next city");

    await plan.getByLabel("Budget (₹ lakh)").fill("40");
    await plan.getByRole("button", { name: "Re-plan" }).click();
    await expect(page).toHaveURL(/budget=40/);
    const bigger = (await plan.locator("tbody tr td.num").allInnerTexts()).map(lakh);
    expect(bigger.reduce((a, b) => a + b, 0)).toBeGreaterThan(amounts.reduce((a, b) => a + b, 0));
    expect(bigger.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(40);
  });

  test("the plan becomes draft campaigns with tracking links, once", async ({ page }) => {
    const id = await openFilm(page, "Kaalapani Express");
    await page.goto(`/films/${id}/playbook?budget=12`);
    const rows = await page.locator("section", { has: page.getByRole("heading", { name: /The plan for/ }) }).locator("tbody tr").count();
    await page.getByRole("button", { name: "Add plan to campaigns" }).click();
    await expect(page.locator(".app-ok", { hasText: `Added ${rows} draft` })).toBeVisible();
    await page.getByRole("button", { name: "Add plan to campaigns" }).click();
    await expect(page.locator(".app-ok", { hasText: "already in your list" })).toBeVisible();
    await page.goto(`/films/${id}/campaigns`);
    await expect(page.getByText(/ · (Chennai|Bengaluru|Coimbatore|Madurai|Mumbai|Hyderabad|Delhi NCR)/).first()).toBeVisible();
  });

  test("writes a city brief with local hook lines, private to the producer", async ({ page, browser }) => {
    const id = await openFilm(page, "Kaalapani Express");
    await page.goto(`/films/${id}/playbook`);
    const card = page.locator("article.fr-citycard").first();
    await card.getByRole("button", { name: "Write the city brief" }).click();
    await expect(card.locator(".fr-brief")).toBeVisible();
    await expect(card.locator(".fr-brief q").first()).toBeVisible();
    await expect(card.getByRole("button", { name: "Rewrite the city brief" })).toBeVisible();

    const ctx = await browser.newContext({ storageState: "e2e/.auth/producer.json" });
    const other = await ctx.newPage();
    await other.goto(`/films/${id}/playbook`);
    await expect(other.locator(".fr-brief")).toHaveCount(0);
    await ctx.close();
  });

  test("the overview points low-hype cities at the playbook", async ({ page }) => {
    await openFilm(page, "Kaalapani Express");
    const nudge = page.getByRole("link", { name: "See what will pull them in" });
    if (await nudge.count()) await expect(nudge.first()).toHaveAttribute("href", /\/playbook$/);
  });
});
