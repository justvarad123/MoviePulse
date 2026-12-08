import { test, expect } from "@playwright/test";
import { openFilm } from "./helpers";

test.use({ storageState: "e2e/.auth/admin.json" });

test.describe("keyboard and structure", () => {
  test("first Tab reveals a skip link that jumps to the content", async ({ page }) => {
    await page.goto("/dashboard");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main$/);
  });

  test("film pages have one h1 and labelled form fields", async ({ page }) => {
    const id = await openFilm(page, "Dhuaan");
    for (const path of ["", "/markets", "/social", "/money"]) {
      await page.goto(`/films/${id}${path}`);
      await expect(page.locator("h1")).toHaveCount(1);
      const unlabelled = await page.locator("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea").evaluateAll((els) =>
        els.filter((el) => !(el as HTMLInputElement).labels?.length && !el.getAttribute("aria-label") && !el.getAttribute("aria-labelledby")).map((el) => (el as HTMLInputElement).name));
      expect(unlabelled, `unlabelled fields on ${path || "overview"}`).toEqual([]);
    }
  });
});
