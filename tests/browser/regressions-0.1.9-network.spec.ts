import { test, expect, type Page } from "@playwright/test";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { createNetworkMonitor } from "../../src/network-monitoring";
import { debugScreenshot } from "../../src/screenshots";
import { checkAccessibility } from "../../src/accessibility";

const ORIGIN = "http://playwright-tools-0-1-9.test";
const BODY = JSON.stringify({ name: "żółw" }); // multi-byte: byte length differs from string length

async function serveFakeSite(page: Page) {
  await page.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/") {
      await route.fulfill({ contentType: "text/html", body: "<h1>home</h1>" });
    } else {
      await route.fulfill({ contentType: "application/json", body: BODY });
    }
  });
  await page.goto(`${ORIGIN}/`);
}

async function fetchAll(page: Page, paths: string[], method = "GET") {
  await page.evaluate(
    async ({ origin, paths, method }) => {
      await Promise.all(paths.map((p) => fetch(`${origin}${p}`, { method })));
    },
    { origin: ORIGIN, paths, method },
  );
}

test.describe("network monitoring (0.1.9)", () => {
  test("reports response sizes in bytes without capturing bodies", async ({ page }) => {
    await serveFakeSite(page);
    const monitor = createNetworkMonitor(page, { urlFilter: "/api/" });

    await monitor.start();
    await fetchAll(page, ["/api/1", "/api/2"]);
    await monitor.stop();

    const bytes = Buffer.byteLength(BODY);
    expect(bytes).not.toBe(BODY.length);
    const report = monitor.getReport();
    expect(report.summary.totalResponses).toBe(2);
    expect(report.summary.totalDataTransferred).toBe(2 * bytes);
    expect(report.performanceMetrics.averageResponseSize).toBe(bytes);
    expect(report.urlAnalysis.largestResponses[0].size).toBe(bytes);
  });

  test("lower-case methodFilter, /g getEventsByUrl and request pairing", async ({ page }) => {
    await serveFakeSite(page);
    const monitor = createNetworkMonitor(page, { methodFilter: ["get"], urlFilter: "/api/" });

    await monitor.start();
    await fetchAll(page, ["/api/1", "/api/2", "/api/3", "/api/4"]);
    await fetchAll(page, ["/api/post"], "POST");
    await monitor.stop();

    const responses = monitor.getEventsByType("response");
    expect(responses).toHaveLength(4);
    for (const event of responses) {
      expect(event.request?.id).toBe(event.id);
      expect(event.request?.method).toBe("GET");
    }
    expect(monitor.getEventsByUrl(/\/api\/\d/g)).toHaveLength(8); // 4 requests + 4 responses
  });
});

test.describe("debugScreenshot (0.1.9)", () => {
  test.use({ actionTimeout: 0 });

  test("skips missing locators, highlights every match and leaves the page's own .debug-overlay", async ({ page }) => {
    test.setTimeout(10_000);
    await page.setContent(`
      <div class="debug-overlay" id="own">page widget</div>
      <button style="border: 1px solid blue">One</button>
      <button>Two</button>
      <script>
        window.highlighted = new Set();
        new MutationObserver((records) => {
          for (const r of records) if (r.target.style.border.includes("red")) window.highlighted.add(r.target.textContent);
        }).observe(document.body, { attributes: true, attributeFilter: ["style"], subtree: true });
      </script>`);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pwt-debug-019-"));

    try {
      await debugScreenshot(page, "debug", {
        path: dir,
        highlightElements: [page.locator("#does-not-exist"), page.locator("button")],
      });

      // MutationObserver callbacks run as microtasks; give them a turn
      const highlighted = await page.evaluate(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        return [...(window as any).highlighted].sort();
      });
      expect(highlighted).toEqual(["One", "Two"]);
      await expect(page.locator("#own")).toHaveCount(1);
      await expect(page.locator("[data-playwright-tools-debug-overlay]")).toHaveCount(0);
      expect(await page.locator("button").evaluateAll((els) => els.map((el) => el.style.border))).toEqual([
        "1px solid blue",
        "",
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe("checkAccessibility (0.1.9)", () => {
  const all = { checkRole: true, checkLabel: true, checkDescription: true };

  test("resolves aria-labelledby and aria-describedby to text", async ({ page }) => {
    await page.setContent(`
      <span id="l1">Save</span><span id="l2">draft</span><span id="d1">Saves  without publishing</span>
      <div id="t" aria-labelledby="l1 l2" aria-describedby="d1" tabindex="0">icon</div>`);
    const info = await checkAccessibility(page.locator("#t"), all);
    expect(info.accessibleName).toBe("Save draft");
    expect(info.accessibleDescription).toBe("Saves without publishing");
    expect(info.role).toBeNull();
    expect(info.focusable).toBe(true);
  });

  test("names from <label for>, wrapping <label>, alt and title", async ({ page }) => {
    await page.setContent(`
      <label for="email">E-mail</label><input id="email" value="x@y.z">
      <label>Colour <select id="colour"><option>Red</option></select></label>
      <img id="logo" src="data:," alt="Company logo">
      <input id="titled" title="Search the site">
      <input id="submit" type="submit">`);
    expect((await checkAccessibility(page.locator("#email"), all)).accessibleName).toBe("E-mail");
    expect((await checkAccessibility(page.locator("#colour"), all)).accessibleName).toBe("Colour");
    expect((await checkAccessibility(page.locator("#logo"), all)).accessibleName).toBe("Company logo");
    expect((await checkAccessibility(page.locator("#titled"), all)).accessibleName).toBe("Search the site");
    expect((await checkAccessibility(page.locator("#submit"), all)).accessibleName).toBe("Submit");
  });

  test("implicit roles of native elements; explicit role wins", async ({ page }) => {
    await page.setContent(`
      <button id="button">Go</button>
      <a id="link" href="#">Home</a>
      <input id="checkbox" type="checkbox">
      <input id="text">
      <select id="select"><option>a</option></select>
      <select id="multi" multiple><option>a</option></select>
      <textarea id="textarea"></textarea>
      <h2 id="heading">Title</h2>
      <nav id="nav"></nav><main id="main"></main><header id="header"></header><footer id="footer"></footer>
      <ul id="list"><li id="item">x</li></ul>
      <table id="table"></table><form id="form"></form>
      <button id="tab" role="tab">Tab</button>`);
    const expected: Record<string, string> = {
      button: "button",
      link: "link",
      checkbox: "checkbox",
      text: "textbox",
      select: "combobox",
      multi: "listbox",
      textarea: "textbox",
      heading: "heading",
      nav: "navigation",
      main: "main",
      header: "banner",
      footer: "contentinfo",
      list: "list",
      item: "listitem",
      table: "table",
      form: "form",
      tab: "tab",
    };
    for (const [id, role] of Object.entries(expected)) {
      expect((await checkAccessibility(page.locator(`#${id}`), { checkRole: true })).role, id).toBe(role);
    }
  });

  test("focusable is false for <a> without href, disabled controls and contenteditable=false", async ({ page }) => {
    await page.setContent(`
      <a id="nohref">anchor</a>
      <a id="href" href="#">link</a>
      <button id="disabled" disabled>x</button>
      <fieldset disabled><input id="in-fieldset"></fieldset>
      <div id="ce-false" contenteditable="false">x</div>
      <div id="ce-true" contenteditable="true">x</div>
      <input id="hidden" type="hidden">`);
    const focusable = async (id: string) => (await checkAccessibility(page.locator(`#${id}`))).focusable;
    expect(await focusable("nohref")).toBe(false);
    expect(await focusable("href")).toBe(true);
    expect(await focusable("disabled")).toBe(false);
    expect(await focusable("in-fieldset")).toBe(false);
    expect(await focusable("ce-false")).toBe(false);
    expect(await focusable("ce-true")).toBe(true);
    expect(await focusable("hidden")).toBe(false);
  });
});
