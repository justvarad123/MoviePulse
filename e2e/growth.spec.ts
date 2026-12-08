import { test, expect } from "@playwright/test";
import { openFilm, trackErrors } from "./helpers";

test.use({ storageState: "e2e/.auth/admin.json" });
test.describe.configure({ mode: "serial" });

test.describe("growth engine", () => {
  test("shows a strategy, ranked options with ranges, and the opportunity score", async ({ page }) => {
    const errors = trackErrors(page);
    const id = await openFilm(page, "Kaalapani Express");
    await page.goto(`/films/${id}/growth`);
    await expect(page.getByRole("heading", { name: "Growth strategy" })).toBeVisible();
    await expect(page.locator(".fr-stat").first()).toContainText("Priority city");

    const opts = page.locator("li.fr-option");
    expect(await opts.count()).toBeGreaterThanOrEqual(2);
    await expect(opts.first()).toContainText(/\d[\d,]*–\d[\d,]* extra tickets/);
    await expect(opts.first()).toContainText("How we'll know");
    const returns = (await opts.locator(".fr-pull b").allInnerTexts()).map((t) => Number(t.replace("×", "")));
    expect(returns).toEqual([...returns].sort((a, b) => b - a));

    await expect(page.getByRole("heading", { name: "City Opportunity Score" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Where would the next ₹50,000 go?" })).toBeVisible();
    await expect(page.locator(".fr-gaps li").first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("a recommended option becomes a test that waits for approval, then measures", async ({ page }) => {
    const id = await openFilm(page, "Kaalapani Express");
    await page.goto(`/films/${id}/growth`);
    const first = page.locator("li.fr-option").first();
    const name = (await first.locator("h3").innerText()).trim();
    await first.getByRole("button", { name: "Set up as a test" }).click();
    await expect(first.locator(".app-ok")).toContainText("waiting for your approval");
    await page.reload();

    const pending = page.locator(".fr-approve-item", { hasText: name });
    await expect(pending).toBeVisible();
    await expect(pending).toContainText(/Test .+ against .+ on (search buzz|bookings)/);
    await pending.getByRole("button", { name: "Approve test" }).click();
    // Once approved, the test leaves the approval queue and shows up under results.
    await expect(page.locator(".fr-approve-item", { hasText: name })).toHaveCount(0);
    const row = page.locator("section", { has: page.getByRole("heading", { name: /Tests: did it actually work/ }) }).locator("tr", { hasText: name });
    await expect(row).toContainText(/Measuring|Waiting for data|Worked|No clear effect|Fell behind/);

    // A second test in the same city would blur both results, so it's refused.
    const city = name.split(" · ")[1];
    const sameCity = page.locator("li.fr-option", { has: page.locator("h3", { hasText: new RegExp(`· ${city}$`) }) }).first();
    if (await sameCity.count()) {
      await sameCity.getByRole("button", { name: "Set up as a test" }).click();
      await expect(sameCity.locator(".app-error")).toContainText("already has a test");
    }

    await page.goto(`/films/${id}/campaigns`);
    await expect(page.getByText(name).first()).toBeVisible();
  });

  test("a self-run test can be added, and a city can't be its own control", async ({ page }) => {
    const id = await openFilm(page, "Kaalapani Express");
    await page.goto(`/films/${id}/growth`);
    await page.getByText("Add a test you're running yourself").click();
    const form = page.locator("details.fr-add form");
    await form.getByLabel("Name").fill("Same city check");
    await form.getByLabel("Test city").selectOption("Pune");
    await form.getByLabel("Control city").selectOption("Pune");
    await form.getByLabel("End").fill("2026-12-20");
    await form.getByRole("button", { name: "Add test" }).click();
    await expect(form.locator(".app-error")).toContainText("must be different");

    // React resets the form after each submit, so fill it again.
    await form.getByLabel("Name").fill("Pune college drive");
    await form.getByLabel("Test city").selectOption("Pune");
    await form.getByLabel("Control city").selectOption("Ahmedabad");
    await form.getByLabel("End").fill("2026-12-20");
    await form.getByRole("button", { name: "Add test" }).click();
    await expect(page.locator("tr", { hasText: "Pune college drive" })).toContainText("Pune vs Ahmedabad");
  });

  test("tests are private to each producer", async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: "e2e/.auth/producer.json" });
    const page = await ctx.newPage();
    const id = await openFilm(page, "Kaalapani Express");
    await page.goto(`/films/${id}/growth`);
    await expect(page.getByText("Pune college drive")).toHaveCount(0);
    await ctx.close();
  });
});
