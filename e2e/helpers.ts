import { expect, type Page } from "@playwright/test";

export const ADMIN = { name: "Asha Admin", email: "admin@moviepulse.test", password: "e2e-Admin-pass-123" };
export const PRODUCER = { name: "Prakash Producer", email: "producer@moviepulse.test", password: "e2e-Producer-pass-123" };
export const CRON_SECRET = "e2e-cron-secret-0123456789abcdef";

export async function signUp(page: Page, u: { name: string; email: string; password: string }) {
  await page.goto("/signup");
  await page.getByLabel(/name/i).fill(u.name);
  await page.getByLabel(/email/i).fill(u.email);
  await page.getByLabel(/password/i).fill(u.password);
  await page.getByRole("button", { name: /create account/i }).click();
  await page.waitForURL("**/dashboard");
}

export async function logIn(page: Page, u: { email: string; password: string }) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill(u.email);
  await page.getByLabel(/password/i).fill(u.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Open a film from All releases by title and return its id. */
export async function openFilm(page: Page, title: string) {
  await page.goto("/releases");
  await page.locator("a.app-film", { has: page.locator(".app-film-title", { hasText: new RegExp(`^${title}$`) }) }).first().click();
  await page.waitForURL(/\/films\/\d+$/);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  return Number(new URL(page.url()).pathname.split("/")[2]);
}

/** Fail the test on any uncaught page error or console error. */
export function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  return errors;
}
