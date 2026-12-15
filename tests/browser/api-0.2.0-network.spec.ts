import { test, expect, type Page } from "@playwright/test";
import { navigateSPA, waitForPageIdle } from "../../src/navigation";
import { waitForNetworkRequest } from "../../src/network";
import { createNetworkMonitor } from "../../src/network-monitoring";

const ORIGIN = "http://playwright-tools-020.test";

/** A tiny client-side router: renders `location.pathname` into #view on load and on popstate. */
const SPA_HTML = `<!doctype html>
<div id="view"></div>
<script>
  window.loads = (window.loads || 0) + 1;
  function render() { document.getElementById("view").textContent = "route:" + location.pathname; }
  window.addEventListener("popstate", render);
  render();
</script>`;

async function serveFakeSite(page: Page) {
  await page.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/")) {
      await route.fulfill({ contentType: "application/json", body: JSON.stringify({ path: url.pathname }) });
      return;
    }
    await route.fulfill({ contentType: "text/html", body: SPA_HTML });
  });
}

test.describe("navigateSPA clientSide", () => {
  test("changes the route without reloading and the router renders it", async ({ page }) => {
    await serveFakeSite(page);
    await page.goto(`${ORIGIN}/home`, { waitUntil: "load" });
    await page.evaluate(() => ((window as any).marker = "same-document"));

    await navigateSPA(page, "/users/42", { clientSide: true, waitForSelector: "text=route:/users/42", timeout: 5000 });

    expect(page.url()).toBe(`${ORIGIN}/users/42`);
    expect(await page.evaluate(() => (window as any).marker)).toBe("same-document");
    expect(await page.evaluate(() => (window as any).loads)).toBe(1);
  });

  test("the default still does a full page.goto", async ({ page }) => {
    await serveFakeSite(page);
    await page.goto(`${ORIGIN}/home`, { waitUntil: "load" });
    await page.evaluate(() => ((window as any).marker = "old"));

    await navigateSPA(page, `${ORIGIN}/other`);

    await expect(page.locator("#view")).toHaveText("route:/other");
    expect(await page.evaluate(() => (window as any).marker)).toBeUndefined();
  });
});

test.describe("glob URL matching against real requests", () => {
  test("waitForNetworkRequest match: 'glob'", async ({ page }) => {
    await serveFakeSite(page);
    await page.goto(`${ORIGIN}/home`, { waitUntil: "load" });

    const [response] = await Promise.all([
      waitForNetworkRequest(page, "**/api/users/*", { match: "glob", timeout: 5000 }),
      page.evaluate(async () => {
        await fetch("/api/users/7/details"); // `*` does not cross `/`: must not match
        await fetch("/api/users/7");
      }),
    ]);
    expect(new URL(response.url()).pathname).toBe("/api/users/7");
  });

  test("monitor urlFilter with match: 'glob' and getEventsByUrl glob", async ({ page }) => {
    await serveFakeSite(page);
    await page.goto(`${ORIGIN}/home`, { waitUntil: "load" });

    const monitor = createNetworkMonitor(page, { urlFilter: "**/api/**", match: "glob" });
    await monitor.start();
    await page.evaluate(async () => {
      await fetch("/api/a");
      await fetch("/api/b/c");
      await fetch("/not-api");
    });
    await monitor.stop();

    const urls = monitor.getEventsByType("request").map((e) => new URL(e.request!.url).pathname);
    expect(urls.sort()).toEqual(["/api/a", "/api/b/c"]);
    expect(monitor.getEventsByUrl("/api/*", "glob").map((e) => e.type)).toEqual(["request", "response"]);
    expect(monitor.getReport().events).toHaveLength(4);
  });
});

test.describe("waitForPageIdle noMutations", () => {
  test("waits until the DOM stops changing", async ({ page }) => {
    await page.setContent(`<div id="n">0</div>
      <script>
        let i = 0;
        const t = setInterval(() => { document.getElementById("n").textContent = String(++i); if (i === 10) clearInterval(t); }, 30);
      </script>`);

    await waitForPageIdle(page, { networkIdle: false, noAnimations: false, noMutations: true, settleTime: 150 });

    await expect(page.locator("#n")).toHaveText("10");
  });

  test("rejects when the DOM never settles within the timeout", async ({ page }) => {
    await page.setContent(`<div id="n">0</div>
      <script>let i = 0; setInterval(() => { document.getElementById("n").textContent = String(++i); }, 20);</script>`);

    await expect(
      waitForPageIdle(page, { networkIdle: false, noAnimations: false, noMutations: true, timeout: 500 }),
    ).rejects.toThrow(/DOM kept changing/);
  });
});
