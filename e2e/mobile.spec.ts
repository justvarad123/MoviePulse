import { test, expect } from "@playwright/test";
import { openFilm } from "./helpers";

test.use({ storageState: "e2e/.auth/admin.json" });

test("film workspace works on a phone without sideways scrolling", async ({ page }) => {
  const id = await openFilm(page, "Kaalapani Express");
  for (const path of ["", "/social", "/markets"]) {
    await page.goto(`/films/${id}${path}`);
    await expect(page.getByRole("navigation", { name: "Film sections" })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `horizontal overflow on ${path || "overview"}`).toBeLessThanOrEqual(1);
  }
});
