import { test, expect, type Page } from "@playwright/test";
import { openFilm, trackErrors } from "./helpers";

test.use({ storageState: "e2e/.auth/admin.json" });
test.describe.configure({ mode: "serial" });

const iso = (d: Date) => d.toISOString().slice(0, 10);
const ist = (offsetDays = 0) => iso(new Date(Date.now() + 5.5 * 3_600_000 + offsetDays * 86_400_000));
// The mock API sets release dates in UTC days (scripts/mock-apis.mjs), so match that.
const utc = (offsetDays = 0) => iso(new Date(Date.now() + offsetDays * 86_400_000));
const dmy = (isoDay: string) => isoDay.split("-").reverse().join("/");

async function importCsv(page: Page, name: string, csv: string, reportDay: string, source = "bookmyshow") {
  const form = page.locator("form", { has: page.getByRole("button", { name: "Import report" }) });
  await form.locator('input[type="file"]').setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(csv) });
  await form.getByLabel("From").selectOption(source);
  await form.getByLabel("Report taken on").fill(reportDay);
  await form.getByRole("button", { name: "Import report" }).click();
}

test.describe("ticket-sales import", () => {

  test("advance bookings: two snapshots give KPIs and a booking pace", async ({ page }) => {
    const errors = trackErrors(page);
    const id = await openFilm(page, "Dhuaan");
    await page.goto(`/films/${id}/tickets`);
    await expect(page.getByText("No reports yet.")).toBeVisible();

    const head = "Show Date,City,Cinema,Shows,Capacity,Tickets Sold,Gross\n";
    const opening = utc(12); // the mock's Dhuaan releases 12 days from today
    const older = head + [
      `${dmy(opening)},Pune,Example Kothrud,8,1800,300,"75,000"`,
      `${dmy(opening)},Mumbai,Example Andheri,12,2900,500,"1,50,000"`,
    ].join("\n");
    await importCsv(page, "dhuaan-advance-old.csv", older, ist(-2));
    await expect(page.locator(".app-ok", { hasText: "Imported 2 rows: 1 show day across 2 cities." })).toBeVisible();

    const newer = head + [
      `${dmy(opening)},Pune,Example Kothrud,8,1800,540,"1,35,000"`,
      `${dmy(opening)},Mumbai,Example Andheri,12,2900,860,"2,58,000"`,
      `${dmy(utc(13))},Mumbai,Example Andheri,12,2900,120,"36,000"`,
      `not a date,Mumbai,Example Andheri,1,1,1,1`,
    ].join("\n");
    await importCsv(page, "dhuaan-advance-new.csv", newer, ist(0));
    await expect(page.locator(".app-ok", { hasText: /Imported 3 rows.*Skipped 1\./ })).toBeVisible();
    await expect(page.getByText("Row 5: Unreadable show date")).toBeVisible();

    const adv = page.locator("section", { has: page.getByRole("heading", { name: "Before release: advance bookings" }) });
    await expect(adv).toContainText(/1[12] days before release/);
    await expect(adv.locator(".mp-kpi", { hasText: "Opening-day tickets" }).locator(".mp-kpi-value")).toHaveText("1,400");
    await expect(adv.locator(".mp-kpi", { hasText: "Opening-day tickets" })).toContainText("+600 since");
    await expect(adv.locator(".mp-kpi", { hasText: "All days on sale" }).locator(".mp-kpi-value")).toHaveText("1,520");
    await expect(adv.locator(".mp-kpi", { hasText: "All days on sale" })).toContainText("₹4.29 L gross");
    await expect(adv.getByRole("heading", { name: "Opening-day booking pace" })).toBeVisible();
    await expect(adv.locator("svg").first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("re-importing the same report replaces rows instead of double counting", async ({ page }) => {
    const id = await openFilm(page, "Dhuaan");
    await page.goto(`/films/${id}/tickets`);
    const head = "Show Date,City,Cinema,Shows,Capacity,Tickets Sold,Gross\n";
    await importCsv(page, "dhuaan-advance-new.csv", head + `${dmy(utc(12))},Pune,Example Kothrud,8,1800,540,"1,35,000"\n${dmy(utc(12))},Mumbai,Example Andheri,12,2900,860,"2,58,000"`, ist(0));
    await expect(page.locator(".app-ok")).toBeVisible();
    const adv = page.locator("section", { has: page.getByRole("heading", { name: "Before release: advance bookings" }) });
    await expect(adv.locator(".mp-kpi", { hasText: "Opening-day tickets" }).locator(".mp-kpi-value")).toHaveText("1,400");
    await expect(page.locator("section", { has: page.getByRole("heading", { name: "Imported reports" }) }).locator("tbody tr")).toHaveCount(3);
  });

  test("an Excel report after release gives occupancy, drop-off and show advice, and feeds Theatres", async ({ page }) => {
    const errors = trackErrors(page);
    const id = await openFilm(page, "Ranbhoomi 2");
    await page.goto(`/films/${id}/tickets`);
    const form = page.locator("form", { has: page.getByRole("button", { name: "Import report" }) });
    await form.locator('input[type="file"]').setInputFiles("e2e/fixtures/ticket-report.xlsx");
    await form.getByLabel("From").selectOption("exhibitor");
    await form.getByRole("button", { name: "Import report" }).click();
    await expect(page.locator(".app-ok", { hasText: "Imported 6 rows: 2 show days across 3 cities." })).toBeVisible();

    const act = page.locator("section", { has: page.getByRole("heading", { name: "After release: tickets and occupancy" }) });
    await expect(act.locator(".mp-kpi", { hasText: "Tickets so far" }).locator(".mp-kpi-value")).toHaveText("8,720");
    await expect(act.locator(".mp-kpi", { hasText: "Gross so far" }).locator(".mp-kpi-value")).toHaveText("₹22.91 L");
    await expect(act.locator(".mp-kpi", { hasText: "Best day" }).locator(".mp-kpi-value")).toHaveText("20 Nov 2026");
    await expect(act.getByRole("row", { name: /21 Nov/ })).toContainText("-25%");

    const cities = act.locator("table", { has: page.getByRole("columnheader", { name: "Shows advice" }) });
    await expect(cities.getByRole("row", { name: /Hyderabad/ })).toContainText("Add shows"); // 65%
    await expect(cities.getByRole("row", { name: /Pune/ })).toContainText("Cut / move shows"); // 9%
    await expect(cities.getByRole("row", { name: /Bengaluru/ })).toContainText("Hold"); // 35%

    await page.goto(`/films/${id}/theatres`);
    await expect(page.getByRole("row", { name: /Hyderabad/ }).first()).toContainText("65%");
    expect(errors).toEqual([]);
  });

  test("a file without the needed columns is refused with a clear reason", async ({ page }) => {
    const id = await openFilm(page, "Pune 411");
    await page.goto(`/films/${id}/tickets`);
    await importCsv(page, "wrong.csv", "Name,Value\nfoo,1\n", ist(0));
    await expect(page.locator(".app-error")).toContainText("Couldn't find the header row");
    await expect(page.getByText("No reports yet.")).toBeVisible();
  });

  test("the template downloads as CSV", async ({ page }) => {
    const res = await page.request.get("/api/tickets/template");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/csv");
    expect(await res.text()).toMatch(/^Show Date,City,Cinema,Screens,Shows,Capacity,Tickets Sold,Occupancy %,Gross/);
  });

  test("another producer can't see these numbers", async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: "e2e/.auth/producer.json" });
    const page = await ctx.newPage();
    const id = await openFilm(page, "Dhuaan");
    await page.goto(`/films/${id}/tickets`);
    await expect(page.getByText("No reports yet.")).toBeVisible();
    await ctx.close();
  });

  test("deleting an import removes its rows", async ({ page }) => {
    const id = await openFilm(page, "Ranbhoomi 2");
    await page.goto(`/films/${id}/tickets`);
    await page.getByRole("button", { name: "Delete ticket-report.xlsx" }).click();
    await expect(page.getByText("No reports yet.")).toBeVisible();
  });
});
