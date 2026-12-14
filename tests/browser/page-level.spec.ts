import { test, expect, type Page } from "@playwright/test";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { createNetworkMonitor } from "../../src/network-monitoring";
import { waitForNetworkRequest } from "../../src/network";
import { waitForPageIdle } from "../../src/navigation";
import { debugScreenshot } from "../../src/screenshots";
import { safeClick } from "../../src/interactions";

const ORIGIN = "http://playwright-tools.test";

async function serveFakeSite(page: Page) {
  await page.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/") {
      await route.fulfill({ contentType: "text/html", body: "<h1>home</h1>" });
    } else {
      await route.fulfill({ contentType: "application/json", body: JSON.stringify({ path: url.pathname }) });
    }
  });
  await page.goto(`${ORIGIN}/`);
}

test.describe("network monitoring", () => {
  test("pairs every response with its request and records a report after stop()", async ({ page }) => {
    await serveFakeSite(page);
    const monitor = createNetworkMonitor(page, { methodFilter: undefined, urlFilter: /\/api\//g });

    await monitor.start();
    await page.evaluate(async (origin) => {
      await Promise.all([1, 2, 3, 4].map((i) => fetch(`${origin}/api/item/${i}`)));
    }, ORIGIN);
    await monitor.stop();

    const responses = monitor.getEvents().filter((e) => e.type === "response");
    expect(responses).toHaveLength(4);
    for (const event of responses) {
      expect(event.request, `response ${event.response?.url} has no request`).toBeDefined();
      expect(event.request?.id).toBe(event.id);
    }
  });
});

test.describe("waitForNetworkRequest", () => {
  test("accepts glob-like and regex-special strings without throwing", async ({ page }) => {
    await serveFakeSite(page);

    const [response] = await Promise.all([
      waitForNetworkRequest(page, "/api/search?q=[", { timeout: 5000 }),
      page.evaluate(async (origin) => {
        await fetch(`${origin}/api/other`);
        await fetch(`${origin}/api/search?q=[`);
      }, ORIGIN),
    ]);

    expect(response.url()).toContain("/api/search");
  });

  test("accepts a RegExp", async ({ page }) => {
    await serveFakeSite(page);

    const [response] = await Promise.all([
      waitForNetworkRequest(page, /\/api\/users\/\d+$/, { timeout: 5000 }),
      page.evaluate((origin) => fetch(`${origin}/api/users/42`), ORIGIN),
    ]);

    expect(response.url()).toMatch(/users\/42$/);
  });
});

test.describe("waitForPageIdle", () => {
  test("resolves on a static page with default options", async ({ page }) => {
    await page.setContent(`<button style="transition: color 0.2s">Hello</button>`);

    await waitForPageIdle(page, { timeout: 3000, networkIdle: false });
  });

  test("waits for a finite animation but ignores an infinite spinner", async ({ page }) => {
    await page.setContent(`
      <style>
        @keyframes spin { to { transform: rotate(360deg); } }
        .spinner { animation: spin 1s linear infinite; }
        .fade { animation: spin 400ms linear 1; }
      </style>
      <div class="spinner">*</div><div class="fade">x</div>`);

    const started = Date.now();
    await waitForPageIdle(page, { timeout: 3000, networkIdle: false });

    expect(Date.now() - started).toBeGreaterThanOrEqual(300);
  });
});

test.describe("debugScreenshot", () => {
  test("cleans up the overlay and restores the element's inline styles", async ({ page }) => {
    await page.setContent(`<button style="border: 1px solid blue">Hello</button>`);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pwt-debug-"));

    await debugScreenshot(page, "debug", {
      path: dir,
      highlightElements: [page.locator("button")],
      annotations: ["first <b>line</b>", "second line"],
    });

    await expect(page.locator(".debug-overlay")).toHaveCount(0);
    expect(await page.locator("button").evaluate((el) => el.style.border)).toBe("1px solid blue");
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test.describe("safeClick", () => {
  test("catchErrors returns false within the timeout for a missing element", async ({ page }) => {
    test.setTimeout(10_000);
    // actionTimeout: 0 is Playwright Test's default; the error path must not wait on it.
    await page.setContent(`<p>nothing here</p>`);
    page.setDefaultTimeout(0);

    const started = Date.now();
    const clicked = await safeClick(page.locator("#missing"), { catchErrors: true, timeout: 500 });

    expect(clicked).toBe(false);
    expect(Date.now() - started).toBeLessThan(3000);
  });
});
