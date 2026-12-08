import { test, expect } from "@playwright/test";
import { openFilm, trackErrors } from "./helpers";

test.use({ storageState: "e2e/.auth/admin.json" });

test.describe("cast pull (actor intelligence)", () => {
  test("shows each billed actor's following by language and their other films", async ({ page }) => {
    const errors = trackErrors(page);
    const id = await openFilm(page, "Kaalapani Express");
    await page.goto(`/films/${id}/cast`);
    await expect(page.getByRole("heading", { name: "Cast pull", exact: true })).toBeVisible();

    const lead = page.locator("article.fr-citycard", { has: page.getByRole("heading", { name: "Arjun Selvam" }) });
    await expect(lead.locator(".app-badge")).toHaveText("Lead");
    await expect(lead.locator(".fr-pull b")).toHaveText(/^\d{1,3}$/);
    await expect(lead.getByRole("list", { name: /following by language/ }).locator("li").first()).toContainText("Tamil");
    // He also appears in Ranbhoomi 2, which MoviePulse tracks.
    await expect(lead.getByRole("link", { name: "Ranbhoomi 2" })).toBeVisible();

    // An actor with no Wikipedia article is shown as unmeasured, not as weak.
    const jailer = page.locator("article.fr-citycard", { has: page.getByRole("heading", { name: "Prakash Iyer" }) });
    await expect(jailer).toContainText("No Wikipedia article found");
    expect(errors).toEqual([]);
  });

  test("maps cast pull to cities and spots where the cast travels", async ({ page }) => {
    const id = await openFilm(page, "Kaalapani Express");
    await page.goto(`/films/${id}/cast`);
    const table = page.locator("section", { has: page.getByRole("heading", { name: "Cast pull by city" }) });
    await expect(table.locator("tbody tr").first()).toContainText("Chennai");
    await expect(page.getByRole("list", { name: "What this means" })).toContainText("Tamil audiences");
    await expect(table.locator("tr", { hasText: "Hyderabad" })).toBeVisible();
  });

  test("compares star power with overlapping releases", async ({ page }) => {
    const id = await openFilm(page, "Dhuaan");
    await page.goto(`/films/${id}/cast`);
    const sec = page.locator("section", { has: page.getByRole("heading", { name: "Star power against nearby releases" }) });
    await expect(sec).toBeVisible();
    await expect(sec.locator("tbody tr").first()).toContainText("Kabir Rathod");
    await expect(sec.locator("tr", { hasText: "Kaalapani Express" })).toContainText("Arjun Selvam");
  });
});
