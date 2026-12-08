import { test, expect } from "@playwright/test";
import { ADMIN, logIn } from "./helpers";

test.describe("accounts", () => {
  test("signed-out visitors are sent to sign in", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/films/1/social");
    await expect(page).toHaveURL(/\/login/);
  });

  test("sign-up rejects a short password", async ({ page }) => {
    await page.goto("/signup");
    await page.getByLabel(/name/i).fill("Short");
    await page.getByLabel(/email/i).fill("short@moviepulse.test");
    // Bypass the browser's minlength check to exercise the server's validation.
    await page.getByLabel(/password/i).evaluate((el) => el.removeAttribute("minlength"));
    await page.getByLabel(/password/i).fill("abc");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /at least 10 characters/i })).toBeVisible();
  });

  test("wrong password is refused without saying whether the account exists", async ({ page }) => {
    await logIn(page, { email: ADMIN.email, password: "not-the-password" });
    await expect(page.locator(".app-status[role=alert]")).toHaveText("Email or password is incorrect.");
    await logIn(page, { email: "nobody@moviepulse.test", password: "not-the-password" });
    await expect(page.locator(".app-status[role=alert]")).toHaveText("Email or password is incorrect.");
  });

  test("sign in and sign out", async ({ page }) => {
    await logIn(page, ADMIN);
    await page.waitForURL("**/dashboard");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL(/\/(login)?$/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });
});
