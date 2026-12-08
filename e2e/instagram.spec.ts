import { test, expect } from "@playwright/test";
import { openFilm, trackErrors } from "./helpers";

test.use({ storageState: "e2e/.auth/admin.json" });
test.describe.configure({ mode: "serial" });

test.describe("Instagram connection", () => {
  test("cancelling on Instagram connects nothing", async ({ page }) => {
    const id = await openFilm(page, "Dhuaan");
    await page.goto(`/films/${id}/social`);
    // Stand-in for the user pressing "Cancel" on Instagram's permission screen.
    // Redirect hops aren't interceptable, so rewrite the app's redirect to Instagram instead.
    await page.route("**/api/instagram/connect**", async (r) => {
      const res = await r.fetch({ maxRedirects: 0 });
      const headers = res.headers();
      await r.fulfill({ response: res, headers: { ...headers, location: `${headers.location}&deny=1` } });
    });
    await page.getByRole("link", { name: "Connect with Instagram" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "You cancelled the Instagram permission request" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Connect with Instagram" })).toBeVisible();
  });

  test("a forged OAuth callback is rejected", async ({ page }) => {
    await page.goto("/api/instagram/callback?code=mockcode123&state=forged.state.value.1.x");
    await expect(page).toHaveURL(/\/dashboard\?ig_error=state/);
  });

  test("connect, see audience cities and posts, then use them in Markets", async ({ page }) => {
    const errors = trackErrors(page);
    const id = await openFilm(page, "Dhuaan");
    await page.goto(`/films/${id}/social`);
    await page.getByRole("link", { name: "Connect with Instagram" }).click();
    await page.waitForURL(new RegExp(`/films/${id}/social\\?connected=1`));

    await expect(page.getByRole("status").filter({ hasText: "Connected @dhuaan.film" })).toBeVisible();
    await expect(page.locator(".mp-kpi", { hasText: "Followers" }).locator(".mp-kpi-value")).toHaveText("48,200");
    await expect(page.locator(".mp-kpi", { hasText: "Reach" }).locator(".mp-kpi-value")).toHaveText("1,82,000");
    await expect(page.getByText("Cities of the people who engaged with the account this month.")).toBeVisible();
    await expect(page.locator(".app-hbars li").first()).toContainText("Mumbai");

    const rows = page.locator("section", { has: page.getByRole("heading", { name: "Recent posts" }) }).locator("tbody tr");
    await expect(rows).toHaveCount(5);
    await expect(rows.first()).toContainText("Trailer drop"); // highest engagement first

    await page.goto(`/films/${id}/markets`);
    await expect(page.getByRole("columnheader", { name: "Your Instagram" })).toBeVisible();
    await expect(page.getByRole("row", { name: /Mumbai/ })).toContainText("%");
    expect(errors).toEqual([]);
  });

  test("sync now refreshes the numbers", async ({ page }) => {
    const id = await openFilm(page, "Dhuaan");
    await page.goto(`/films/${id}/social`);
    await page.getByRole("button", { name: "Sync now" }).click();
    await expect(page.locator(".app-ok", { hasText: /^Synced$/ })).toBeVisible();
  });

  test("another producer can't see this producer's connection", async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: "e2e/.auth/producer.json" });
    const page = await ctx.newPage();
    const id = await openFilm(page, "Dhuaan");
    await page.goto(`/films/${id}/social`);
    await expect(page.getByRole("heading", { name: "Connect the film's Instagram" })).toBeVisible();
    await expect(page.getByText("@dhuaan.film")).toHaveCount(0);
    await ctx.close();
  });

  test("disconnect asks for confirmation, then removes the account", async ({ page }) => {
    const id = await openFilm(page, "Dhuaan");
    await page.goto(`/films/${id}/social`);
    await page.getByText("Disconnect", { exact: true }).click();
    await page.getByRole("button", { name: "Disconnect @dhuaan.film" }).click();
    await expect(page.getByRole("link", { name: "Connect with Instagram" })).toBeVisible();
  });
});
