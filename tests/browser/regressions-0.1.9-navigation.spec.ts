import { test, expect, type Page } from "@playwright/test";
import { assertCurrentUrl, handleRedirect, navigateWithRetry, safeNavigate } from "../../src/navigation";
import { waitForAnyCondition, waitForTextInAnyElement } from "../../src/waiting";

const ORIGIN = "http://playwright-tools.test";

async function serveFakeSite(page: Page) {
  await page.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/redirect") {
      await route.fulfill({
        contentType: "text/html",
        body: `<h1>redirecting</h1><script>setTimeout(() => location.href = "/users/42", 300)</script>`,
      });
      return;
    }
    await route.fulfill({ contentType: "text/html", body: `<h1>${url.pathname}</h1>` });
  });
}

test.describe("safeNavigate / navigateWithRetry expectedUrlPattern without expect", () => {
  test("throws when the final URL does not match", async ({ page }) => {
    await serveFakeSite(page);

    await expect(
      safeNavigate(page, `${ORIGIN}/login`, { waitUntil: "load", expectedUrlPattern: /\/dashboard$/ }),
    ).rejects.toThrow(/to match .*but got "http:\/\/playwright-tools\.test\/login"/);
  });

  test("passes when the final URL matches", async ({ page }) => {
    await serveFakeSite(page);

    await safeNavigate(page, `${ORIGIN}/dashboard`, { waitUntil: "load", expectedUrlPattern: /\/dashboard$/ });
  });

  test("navigateWithRetry fails after retries when the URL never matches", async ({ page }) => {
    await serveFakeSite(page);

    await expect(
      navigateWithRetry(page, `${ORIGIN}/login`, {
        waitUntil: "load",
        expectedUrlPattern: /\/dashboard$/,
        maxRetries: 1,
        retryDelay: 0,
      }),
    ).rejects.toThrow("to match");
  });
});

test.describe("assertCurrentUrl / handleRedirect with globs and relative URLs", () => {
  // page.waitForURL resolves relative strings against baseURL, as in a real project config.
  test.use({ baseURL: ORIGIN });

  test("glob and relative URL pass with and without timeout", async ({ page }) => {
    await serveFakeSite(page);
    await page.goto(`${ORIGIN}/users/42`);

    for (const expected of ["**/users/*", "/users/42", "users/42", `${ORIGIN}/users/*`, `${ORIGIN}/users/42`]) {
      await assertCurrentUrl(page, expected);
      await assertCurrentUrl(page, expected, { timeout: 2000 });
    }
    await assertCurrentUrl(page, /\/users\/\d+$/);
    await expect(assertCurrentUrl(page, "/users")).rejects.toThrow("Expected current URL");
    await expect(assertCurrentUrl(page, "**/orders/*")).rejects.toThrow("Expected current URL");
  });

  test("handleRedirect accepts relative and glob URLs for a real redirect", async ({ page }) => {
    await serveFakeSite(page);
    await page.goto(`${ORIGIN}/redirect`);

    await handleRedirect(page, { fromUrl: "/redirect", toUrl: "**/users/*", timeout: 5000 });
    await assertCurrentUrl(page, "/users/42");
  });

  test("handleRedirect accepts a glob fromUrl with a timeout", async ({ page }) => {
    await serveFakeSite(page);
    await page.goto(`${ORIGIN}/redirect`);

    await handleRedirect(page, { fromUrl: "**/redirect", toUrl: "/users/42", timeout: 5000 });
  });
});

test.describe("waitForTextInAnyElement with actionTimeout: 0", () => {
  test.use({ actionTimeout: 0 });

  test("a locator that matches nothing does not block the timeout", async ({ page }) => {
    await page.setContent(`<div class="status">idle</div>`);
    const started = Date.now();

    await expect(
      waitForTextInAnyElement([page.locator(".missing"), page.locator(".status")], "Success", { timeout: 500 }),
    ).rejects.toThrow("within 500ms");
    expect(Date.now() - started).toBeLessThan(3000);
  });

  test("finds text in a locator that matches several elements", async ({ page }) => {
    await page.setContent(`<p class="msg">one</p><p class="msg">two Success</p><p class="msg">three</p>`);

    const found = await waitForTextInAnyElement([page.locator(".missing"), page.locator(".msg")], "Success", {
      timeout: 2000,
    });

    await expect(found).toHaveText("two Success");
  });

  test("finds text that appears later", async ({ page }) => {
    await page.setContent(`<div class="status">idle</div>
      <script>setTimeout(() => document.querySelector(".status").textContent = "Success", 200)</script>`);

    const found = await waitForTextInAnyElement([page.locator(".missing"), page.locator(".status")], "Success", {
      timeout: 3000,
    });

    await expect(found).toHaveText("Success");
  });
});

test.describe("waitForAnyCondition", () => {
  test("rejects early with the causes when every real condition fails", async ({ page }) => {
    await page.setContent(`<div>nothing</div>`);
    const started = Date.now();

    const error: any = await waitForAnyCondition(
      [() => page.locator(".a").waitFor({ timeout: 100 }), () => page.locator(".b").waitFor({ timeout: 100 })],
      { timeout: 10000 },
    ).catch((e) => e);

    expect(Date.now() - started).toBeLessThan(5000);
    expect(error.errors).toHaveLength(2);
    expect(error.message).toContain("all 2 conditions failed");
    expect(error.message).toContain("[0]");
  });
});
