import { test, expect } from "@playwright/test";
import { openFilm, trackErrors } from "./helpers";

test.use({ storageState: "e2e/.auth/admin.json" });

test.describe("releases and film overview", () => {
  test("all five tracked releases are listed", async ({ page }) => {
    await page.goto("/releases");
    for (const t of ["Dhuaan", "Kaalapani Express", "Pune 411", "Mann Mayura", "Ranbhoomi 2"]) {
      await expect(page.locator(".app-film-title", { hasText: t }).first()).toBeVisible();
    }
  });

  test("overview shows Pulse, trailer data and interest by language", async ({ page }) => {
    const errors = trackErrors(page);
    await openFilm(page, "Kaalapani Express");
    await expect(page.locator(".mp-kpi", { hasText: "Buzz score" }).locator(".mp-kpi-value")).toHaveText(/^\d{1,3}\/100$/);
    await expect(page.locator(".mp-kpi", { hasText: "Trailer views" }).locator(".mp-kpi-value")).toHaveText(/M$/);

    const langs = page.locator("section", { has: page.getByRole("heading", { name: "Interest by language" }) });
    await expect(langs.locator(".fr-langs li")).toHaveCount(4);
    await expect(langs.getByRole("link", { name: "English" })).toHaveAttribute("href", /^https:\/\/en\.wikipedia\.org\/wiki\//);
    await expect(langs.getByRole("link", { name: "Telugu" })).toBeVisible();
    await expect(langs).toContainText("Source: Wikimedia");

    await page.getByText("What makes up the score").click();
    await expect(page.getByText(/wikipedia interest 10%/)).toBeVisible();
    await expect(page.locator(".mp-moments li")).toHaveCount(3);
    expect(errors).toEqual([]);
  });

  test("Reddit chatter (via Monid, beta) shows matching threads and the comment mood", async ({ page }) => {
    await openFilm(page, "Kaalapani Express");
    const reddit = page.locator("section", { has: page.getByRole("heading", { name: /On Reddit/ }) });
    await expect(reddit.getByText("Beta", { exact: true })).toBeVisible();
    // 4 search results, 1 doesn't name the film
    await expect(reddit.locator(".fr-threads li")).toHaveCount(3);
    await expect(reddit.getByRole("link", { name: "Kaalapani Express trailer is pure goosebumps" })).toHaveAttribute("href", /^https:\/\/www\.reddit\.com\//);
    await expect(reddit).toContainText("3 posts");
    await expect(reddit).toContainText("r/kollywood");
    await expect(reddit).toContainText(/From \d+ comments on the busiest threads/);
    await expect(reddit).toContainText("not part of the buzz score");
  });

  test("Reddit filters out posts that only share a one-word title", async ({ page }) => {
    await openFilm(page, "Dhuaan");
    const reddit = page.locator("section", { has: page.getByRole("heading", { name: /On Reddit/ }) });
    await expect(reddit.locator(".fr-threads li")).toHaveCount(2);
    await expect(reddit).not.toContainText("chimney");
  });

  test("a film with no Wikipedia article says so and still has a Pulse", async ({ page }) => {
    await openFilm(page, "Mann Mayura");
    await expect(page.getByText(/No Wikipedia article is linked to this film yet/)).toBeVisible();
    await expect(page.locator(".mp-kpi", { hasText: "Buzz score" }).locator(".mp-kpi-value")).toHaveText(/\/100$/);
  });

  test("Claude campaign ideas can be generated", async ({ page }) => {
    await openFilm(page, "Dhuaan");
    await page.getByRole("button", { name: /generate campaign ideas/i }).click();
    await expect(page.locator(".mp-idea")).toHaveCount(4, { timeout: 15_000 });
  });

  test("adding a film to my slate puts it on the dashboard", async ({ page }) => {
    await openFilm(page, "Pune 411");
    await page.getByRole("button", { name: "+ Add to my slate" }).click();
    await expect(page.getByRole("button", { name: "✓ On my slate" })).toBeVisible();
    await page.goto("/dashboard");
    await expect(page.locator(".app-film-title", { hasText: "Pune 411" })).toBeVisible();
  });

  test("admin sees the new data sources and the job log", async ({ page }) => {
    await page.goto("/admin");
    await expect(page.getByText("Wikipedia pageviews")).toBeVisible();
    await expect(page.getByText("Instagram sign-in")).toBeVisible();
    await expect(page.getByText("Reddit via Monid (beta)")).toBeVisible();
    await expect(page.getByText(/Free tier, up to 150 calls a day/)).toBeVisible();
  });

  test("every film page renders without errors", async ({ page }) => {
    const errors = trackErrors(page);
    const id = await openFilm(page, "Ranbhoomi 2");
    for (const tab of ["cast", "money", "markets", "growth", "playbook", "tickets", "social", "campaigns", "funnel", "trailer", "partners", "autopilot", "theatres", "competitors"]) {
      const res = await page.goto(`/films/${id}/${tab}`);
      expect(res?.status(), tab).toBe(200);
      await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
});
