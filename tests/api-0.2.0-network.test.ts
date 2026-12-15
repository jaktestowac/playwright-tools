import { afterEach, describe, expect, test, vi } from "vitest";
import type { Page } from "@playwright/test";
import { configureTools, resetToolsConfig } from "../src/config";
import { matchUrl, createUrlMatcher } from "../src/url-match";
import { waitForNetworkRequest } from "../src/network";
import { createNetworkMonitor, monitorNetworkDuring } from "../src/network-monitoring";
import {
  assertCurrentUrl,
  isPageReady,
  navigateSPA,
  navigateWithRetry,
  safeNavigate,
  waitForPageIdle,
  waitForPageLoad,
} from "../src/navigation";
import { waitForAnyCondition, waitForTextInAnyElement } from "../src/waiting";
import { retryAction } from "../src/retry";
import { PlaywrightToolsError, createError, isRetryableError } from "../src/error-handling";
import {
  PerformanceAlertMonitor,
  PerformanceMonitor,
  measurePerformance,
  performanceMonitor,
} from "../src/performance";

afterEach(() => {
  resetToolsConfig();
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// URL matcher
// ---------------------------------------------------------------------------
describe("matchUrl", () => {
  const url = "https://example.com/api/users?id=1";

  test("substring", () => {
    expect(matchUrl(url, "/api/users", "substring")).toBe(true);
    expect(matchUrl(url, "/api/u.ers", "substring")).toBe(false);
  });

  test("regex", () => {
    expect(matchUrl(url, "/api/u.ers", "regex")).toBe(true);
    expect(matchUrl(url, "^/api", "regex")).toBe(false);
    expect(() => createUrlMatcher("?q=[", "regex")).toThrow(SyntaxError);
  });

  test("glob follows page.waitForURL rules", () => {
    expect(matchUrl(url, "**/api/users?id=1", "glob")).toBe(true);
    expect(matchUrl("https://example.com/api/users/1", "**/api/*", "glob")).toBe(false); // `*` stops at `/`
    expect(matchUrl("https://example.com/api/users", "**/api/*", "glob")).toBe(true);
    expect(matchUrl(url, "**/api/*", "glob")).toBe(true); // the query has no `/`
    expect(matchUrl("https://example.com/a/b/c", "https://example.com/*/c", "glob")).toBe(false);
    expect(matchUrl("https://example.com/a/b/c", "https://example.com/**/c", "glob")).toBe(true);
    // Relative patterns resolve against the URL's own origin
    expect(matchUrl("https://example.com/dashboard", "/dashboard", "glob")).toBe(true);
    expect(matchUrl("https://example.com/dashboard/x", "/dashboard", "glob")).toBe(false);
    // An absolute pattern without globs must match exactly
    expect(matchUrl("https://example.com/dashboard?x=1", "https://example.com/dashboard", "glob")).toBe(false);
  });

  test("a RegExp ignores the mode and its g flag", () => {
    const re = /users/g;
    for (const mode of ["substring", "regex", "glob"] as const) {
      expect(matchUrl(url, re, mode)).toBe(true);
      expect(matchUrl(url, re, mode)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// waitForNetworkRequest
// ---------------------------------------------------------------------------
function responseMock(url: string, method = "GET", status = 200) {
  return { url: () => url, status: () => status, request: () => ({ method: () => method }) };
}

/** A page whose waitForResponse resolves with the first candidate the predicate accepts. */
function networkPage(urls: string[]) {
  const responses = urls.map((u) => responseMock(u));
  const waitForResponse = vi.fn(async (predicate: (r: any) => boolean, _opts: { timeout: number }) => {
    const found = responses.find((r) => predicate(r));
    if (!found) throw new Error("no match");
    return found;
  });
  return { page: { waitForResponse } as unknown as Page, waitForResponse };
}

describe("waitForNetworkRequest match option", () => {
  test("legacy behaviour without match: substring OR valid regex", async () => {
    const { page } = networkPage(["https://x.test/api/usersid=1"]);
    // "?" acts as a regex quantifier in legacy mode
    await expect(waitForNetworkRequest(page, "/api/users?id=1")).resolves.toBeTruthy();
    // invalid regex still works as substring
    const { page: page2 } = networkPage(["https://x.test/search?q=["]);
    await expect(waitForNetworkRequest(page2, "?q=[")).resolves.toBeTruthy();
  });

  test("match: 'substring' does not treat the string as a regex", async () => {
    const { page } = networkPage(["https://x.test/api/usersid=1"]);
    await expect(waitForNetworkRequest(page, "/api/users?id=1", { match: "substring" })).rejects.toThrow("no match");
  });

  test("match: 'regex' and 'glob'", async () => {
    const { page } = networkPage(["https://x.test/api/users/42"]);
    await expect(waitForNetworkRequest(page, "/users/\\d+$", { match: "regex" })).resolves.toBeTruthy();
    await expect(waitForNetworkRequest(page, "**/api/users/*", { match: "glob" })).resolves.toBeTruthy();
    await expect(waitForNetworkRequest(page, "**/api/*", { match: "glob" })).rejects.toThrow("no match");
  });

  test("a RegExp ignores match", async () => {
    const { page } = networkPage(["https://x.test/api/users/42"]);
    await expect(waitForNetworkRequest(page, /users\/\d+/, { match: "substring" })).resolves.toBeTruthy();
  });

  test("timeout comes from configureTools unless passed", async () => {
    const { page, waitForResponse } = networkPage(["https://x.test/a"]);
    await waitForNetworkRequest(page, "/a");
    expect(waitForResponse.mock.calls[0][1]).toEqual({ timeout: 30000 });
    configureTools({ defaultTimeout: 1234 });
    await waitForNetworkRequest(page, "/a");
    expect(waitForResponse.mock.calls[1][1]).toEqual({ timeout: 1234 });
    await waitForNetworkRequest(page, "/a", { timeout: 99 });
    expect(waitForResponse.mock.calls[2][1]).toEqual({ timeout: 99 });
  });
});

// ---------------------------------------------------------------------------
// Network monitor
// ---------------------------------------------------------------------------
function monitorPage() {
  const handlers: Record<string, (arg: any) => Promise<void>> = {};
  const page = {
    on: vi.fn((event: string, handler: any) => (handlers[event] = handler)),
    off: vi.fn(),
  };
  const request = (url: string) => ({
    url: () => url,
    method: () => "GET",
    resourceType: () => "xhr",
    allHeaders: async () => ({}),
    postData: () => null,
    failure: () => null,
  });
  const response = (req: any) => ({
    url: () => req.url(),
    status: () => 200,
    statusText: () => "OK",
    allHeaders: async () => ({ "content-length": "10" }),
    body: async () => Buffer.from(""),
    request: () => req,
  });
  async function hit(url: string) {
    const req = request(url);
    await handlers.request?.(req);
    await handlers.response?.(response(req));
  }
  return { page: page as unknown as Page, hit };
}

describe("network monitor", () => {
  const urls = ["https://x.test/api/users", "https://x.test/api/users/1", "https://x.test/static/app.js"];

  test("string urlFilter stays substring without match", async () => {
    const { page, hit } = monitorPage();
    const monitor = createNetworkMonitor(page, { urlFilter: "api/u.ers" });
    await monitor.start();
    for (const u of urls) await hit(u);
    await monitor.stop();
    expect(monitor.getEvents()).toHaveLength(0);
  });

  test("urlFilter with match: 'glob' and 'regex'", async () => {
    const { page, hit } = monitorPage();
    const monitor = createNetworkMonitor(page, { urlFilter: "**/api/*", match: "glob" });
    await monitor.start();
    for (const u of urls) await hit(u);
    await monitor.stop();
    expect(new Set(monitor.getEvents().map((e) => e.request?.url))).toEqual(new Set([urls[0]]));

    const { page: page2, hit: hit2 } = monitorPage();
    const monitor2 = createNetworkMonitor(page2, { urlFilter: "api/u.ers", match: "regex" });
    await monitor2.start();
    for (const u of urls) await hit2(u);
    await monitor2.stop();
    expect(monitor2.getEventsByType("request")).toHaveLength(2);
  });

  test("an invalid regex urlFilter with match: 'regex' throws at creation", () => {
    const { page } = monitorPage();
    expect(() => createNetworkMonitor(page, { urlFilter: "[", match: "regex" })).toThrow(SyntaxError);
  });

  test("getEventsByUrl: substring by default, match parameter for regex/glob", async () => {
    const { page, hit } = monitorPage();
    const monitor = createNetworkMonitor(page);
    await monitor.start();
    for (const u of urls) await hit(u);
    await monitor.stop();
    expect(monitor.getEventsByUrl("/api/users")).toHaveLength(4);
    expect(monitor.getEventsByUrl("u.ers")).toHaveLength(0);
    expect(monitor.getEventsByUrl("u.ers", "regex")).toHaveLength(4);
    expect(monitor.getEventsByUrl("**/api/users/*", "glob")).toHaveLength(2);
    expect(monitor.getEventsByUrl(/app\.js$/g, "substring")).toHaveLength(2);
  });

  test("report.events is the same array as report.requests and does not change JSON output", async () => {
    const { page, hit } = monitorPage();
    const monitor = createNetworkMonitor(page);
    await monitor.start();
    await hit(urls[0]);
    await monitor.stop();
    const report = monitor.getReport();
    expect(report.events).toBe(report.requests);
    expect(report.events).toHaveLength(2);
    expect(Object.keys(report)).not.toContain("events");
    expect(JSON.parse(monitor.exportToJson())).not.toHaveProperty("events");
  });

  test("monitorNetworkDuring report has events", async () => {
    const { page, hit } = monitorPage();
    const { report } = await monitorNetworkDuring(page, async () => {
      await hit(urls[0]);
    });
    expect(report.events).toBe(report.requests);
  });

  test("exportToJson and other methods work when destructured", async () => {
    const { page, hit } = monitorPage();
    const monitor = createNetworkMonitor(page);
    const { start, stop, exportToJson, exportToCsv, getReport } = monitor;
    await start();
    await hit(urls[0]);
    await stop();
    expect(JSON.parse(exportToJson()).summary.totalRequests).toBe(1);
    expect(exportToCsv().split("\n")).toHaveLength(3);
    expect(getReport().summary.totalResponses).toBe(1);
  });

  test("analyzeSlowRequests: false leaves slowRequests empty; default keeps them", async () => {
    for (const [analyzeSlowRequests, expected] of [
      [undefined, 1],
      [false, 0],
    ] as const) {
      const { page, hit } = monitorPage();
      const monitor = createNetworkMonitor(page, { slowRequestThreshold: -1, analyzeSlowRequests });
      await monitor.start();
      await hit(urls[0]);
      await monitor.stop();
      // duration may be 0 in a fast test; threshold -1 still needs duration > -1, which 0 satisfies
      expect(monitor.getReport().slowRequests).toHaveLength(expected);
    }
  });
});

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------
function navPage(overrides: Record<string, unknown> = {}) {
  const page: any = {
    goto: vi.fn().mockResolvedValue(undefined),
    waitForLoadState: vi.fn().mockResolvedValue(undefined),
    waitForSelector: vi.fn().mockResolvedValue(undefined),
    waitForFunction: vi.fn().mockResolvedValue(undefined),
    waitForURL: vi.fn().mockResolvedValue(undefined),
    waitForTimeout: vi.fn().mockResolvedValue(undefined),
    evaluate: vi.fn().mockResolvedValue(undefined),
    title: vi.fn().mockResolvedValue("T"),
    url: vi.fn().mockReturnValue("https://example.com/dashboard"),
    ...overrides,
  };
  return page;
}

describe("navigation options", () => {
  test("waitForPageLoad: default networkidle; waitUntil replaces it", async () => {
    const page = navPage();
    await waitForPageLoad(page);
    expect(page.waitForLoadState).toHaveBeenCalledWith("networkidle", { timeout: undefined });

    page.waitForLoadState.mockClear();
    await waitForPageLoad(page, { waitUntil: "load", timeout: 5, requiredElements: ["#app"] });
    expect(page.waitForLoadState.mock.calls).toEqual([["load", { timeout: 5 }]]);
    expect(page.waitForSelector).toHaveBeenCalledWith("#app", { state: "visible", timeout: 5 });
  });

  test("waitForPageIdle: defaults unchanged (networkidle, 100 ms settle, 30000 timeout)", async () => {
    const page = navPage();
    await waitForPageIdle(page);
    expect(page.waitForLoadState).toHaveBeenCalledWith("networkidle", { timeout: 30000 });
    expect(page.waitForTimeout).toHaveBeenCalledWith(100);
    expect(page.evaluate).not.toHaveBeenCalled();
  });

  test("waitForPageIdle: settleTime, waitUntil, noMutations and configureTools timeout", async () => {
    configureTools({ defaultTimeout: 4321 });
    const page = navPage();
    await waitForPageIdle(page, { settleTime: 0, waitUntil: "load", noAnimations: false, noMutations: true });
    expect(page.waitForLoadState.mock.calls).toEqual([["load", { timeout: 4321 }]]);
    expect(page.waitForTimeout).toHaveBeenCalledWith(0);
    expect(page.evaluate).toHaveBeenCalledTimes(1);
    expect(page.evaluate.mock.calls[0][1]).toEqual({ quiet: 0, limit: 4321 });
  });

  test("isPageReady: waitUntil", async () => {
    const page = navPage();
    await expect(isPageReady(page, { waitUntil: "domcontentloaded", timeout: 7 })).resolves.toBe(true);
    expect(page.waitForLoadState).toHaveBeenCalledWith("domcontentloaded", { timeout: 7 });
    await isPageReady(page);
    expect(page.waitForLoadState).toHaveBeenCalledTimes(1);
  });

  test("safeNavigate: a string expectedUrlPattern must be contained in the URL", async () => {
    const page = navPage();
    await expect(safeNavigate(page, "/dashboard", { expectedUrlPattern: "/dash" })).resolves.toBeUndefined();
    await expect(safeNavigate(page, "/dashboard", { expectedUrlPattern: "/login" })).rejects.toThrow(
      'to match "/login"',
    );
  });

  test("navigateWithRetry: retries everything by default; shouldRetry can stop early", async () => {
    const page = navPage({ goto: vi.fn().mockRejectedValue(new Error("net::ERR")) });
    await expect(navigateWithRetry(page, "/x", { maxRetries: 2, retryDelay: 0 })).rejects.toThrow("net::ERR");
    expect(page.goto).toHaveBeenCalledTimes(3);

    page.goto.mockClear();
    const shouldRetry = vi.fn((_error: unknown, attempt: number) => attempt < 2);
    await expect(navigateWithRetry(page, "/x", { maxRetries: 5, retryDelay: 0, shouldRetry })).rejects.toThrow(
      "net::ERR",
    );
    expect(page.goto).toHaveBeenCalledTimes(2);
    expect(shouldRetry.mock.calls.map((c) => c[1])).toEqual([1, 2]);
    expect(shouldRetry.mock.calls[0][0]).toBeInstanceOf(Error);
  });

  test("navigateSPA: default is page.goto with domcontentloaded; waitUntil overrides", async () => {
    const page = navPage();
    await navigateSPA(page, "/a");
    expect(page.goto).toHaveBeenCalledWith("/a", { waitUntil: "domcontentloaded", timeout: undefined });
    await navigateSPA(page, "/b", { waitUntil: "load" });
    expect(page.goto).toHaveBeenLastCalledWith("/b", { waitUntil: "load", timeout: undefined });
    expect(page.evaluate).not.toHaveBeenCalled();
  });

  test("navigateSPA clientSide: pushState in the page, no goto, waits for the URL", async () => {
    const page = navPage({ evaluate: vi.fn().mockResolvedValue("https://example.com/b") });
    await navigateSPA(page, "/b", { clientSide: true, timeout: 50, waitForSelector: "#b" });
    expect(page.goto).not.toHaveBeenCalled();
    expect(page.evaluate.mock.calls[0][1]).toBe("/b");
    expect(page.waitForFunction.mock.calls[0][1]).toBe("https://example.com/b");
    expect(page.waitForFunction.mock.calls[0][2]).toEqual({ timeout: 50 });
    expect(page.waitForSelector).toHaveBeenCalledWith("#b", { timeout: 50 });
  });

  test("assertCurrentUrl glob behaviour is unchanged after moving the helpers", async () => {
    const page = navPage({ url: vi.fn().mockReturnValue("https://example.com/users/42") });
    await expect(assertCurrentUrl(page, "/users/*")).resolves.toBeUndefined();
    await expect(assertCurrentUrl(page, "**/users/42")).resolves.toBeUndefined();
    await expect(assertCurrentUrl(page, "/users")).rejects.toThrow("Expected current URL");
  });
});

// ---------------------------------------------------------------------------
// Waiting: configureTools default timeout
// ---------------------------------------------------------------------------
describe("waiting helpers follow configureTools", () => {
  test("waitForAnyCondition uses the configured default", async () => {
    configureTools({ defaultTimeout: 20 });
    await expect(waitForAnyCondition([() => new Promise<void>(() => {})])).rejects.toThrow("within 20ms");
  });

  test("waitForTextInAnyElement uses the configured default", async () => {
    configureTools({ defaultTimeout: 30 });
    const locator: any = { allTextContents: vi.fn().mockResolvedValue(["nothing"]) };
    await expect(waitForTextInAnyElement([locator], "Success")).rejects.toThrow("within 30ms");
  });
});

// ---------------------------------------------------------------------------
// retryAction
// ---------------------------------------------------------------------------
describe("retryAction timeout and shouldRetry", () => {
  test("shouldRetry: false stops and throws that error without onRetry", async () => {
    const action = vi.fn().mockRejectedValue(new Error("fatal"));
    const onRetry = vi.fn();
    const shouldRetry = vi.fn(() => false);
    await expect(retryAction(action, { maxRetries: 5, baseDelay: 0, shouldRetry, onRetry })).rejects.toThrow("fatal");
    expect(action).toHaveBeenCalledTimes(1);
    expect(shouldRetry).toHaveBeenCalledWith(expect.any(Error), 1);
    expect(onRetry).not.toHaveBeenCalled();
  });

  test("shouldRetry: true keeps the old behaviour", async () => {
    let calls = 0;
    const result = await retryAction(
      async () => {
        if (++calls < 3) throw new Error("flaky");
        return "ok";
      },
      { maxRetries: 5, baseDelay: 0, shouldRetry: () => true },
    );
    expect(result).toBe("ok");
    expect(calls).toBe(3);
  });

  test("timeout bounds a hanging attempt", async () => {
    const start = Date.now();
    const error = await retryAction(() => new Promise(() => {}), { timeout: 50 }).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/timed out after 50ms \(0 failed attempt/);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  test("timeout stops retrying when the next delay would pass the deadline; cause is the last error", async () => {
    // retryAction adds 0-100 ms of random jitter to each delay. Pin it to 0 so the schedule is
    // deterministic (delays 20, 40, 80 ms); otherwise a jitter above 80 ms ends the first delay past
    // the 100 ms deadline and only one attempt runs.
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    const action = vi.fn().mockRejectedValue(new Error("still failing"));
    const error = (await retryAction(action, { maxRetries: 50, baseDelay: 20, timeout: 100 })
      .catch((e: unknown) => e)
      .finally(() => random.mockRestore())) as Error & { cause?: unknown };
    expect(error.message).toMatch(/timed out after 100ms .*Last error: still failing/);
    expect((error.cause as Error).message).toBe("still failing");
    expect(action.mock.calls.length).toBeGreaterThan(1);
    expect(action.mock.calls.length).toBeLessThan(10);
  });

  test("timeout: success before the deadline returns the value", async () => {
    await expect(retryAction(async () => 7, { timeout: 1000 })).resolves.toBe(7);
  });

  test("timeout: 0 means no deadline; invalid values throw", async () => {
    await expect(retryAction(async () => 1, { timeout: 0 })).resolves.toBe(1);
    await expect(retryAction(async () => 1, { timeout: -1 })).rejects.toThrow(/timeout/);
  });
});

// ---------------------------------------------------------------------------
// error-handling generics (runtime unchanged)
// ---------------------------------------------------------------------------
describe("PlaywrightToolsError generic context", () => {
  test("typed context via type argument; default context still {}", () => {
    const typed = createError<{ selector: string }>("x", "ELEMENT_NOT_FOUND", { selector: "#a" });
    expect(typed.context.selector).toBe("#a");
    expect(typed.code).toBe("ELEMENT_NOT_FOUND");
    const plain = new PlaywrightToolsError("m", "C");
    expect(plain.context).toEqual({});
    expect(isRetryableError(createError("t", "TIMEOUT_EXCEEDED"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// performance
// ---------------------------------------------------------------------------
describe("performance", () => {
  test("failed metrics carry failed: true and the legacy context.error", async () => {
    const monitor = new PerformanceMonitor();
    await expect(
      monitor.measure(async () => {
        throw new Error("x");
      }, "op"),
    ).rejects.toThrow("x");
    expect(() =>
      monitor.measureSync(() => {
        throw new Error("y");
      }, "op"),
    ).toThrow("y");
    const metrics = monitor.getMetrics("op");
    expect(metrics.every((m) => m.failed === true && m.context?.error === true)).toBe(true);
    expect(monitor.getSummary("op").errorCount).toBe(2);
  });

  test("errorCount counts failed OR the legacy flag, and alerts follow", () => {
    class Exposed extends PerformanceAlertMonitor {
      add(metric: any) {
        this.recordMetric("op", metric);
      }
    }
    const monitor = new Exposed();
    monitor.add({ duration: 1, startTime: 0, endTime: 1, failed: true });
    monitor.add({ duration: 1, startTime: 0, endTime: 1, context: { error: true } });
    monitor.add({ duration: 1, startTime: 0, endTime: 1 });
    expect(monitor.getSummary("op").errorCount).toBe(2);
    expect(monitor.getAlerts().filter((a) => a.type === "error")).toHaveLength(2);
  });

  function decorate<T extends object>(proto: T, key: keyof T & string, name: string) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, key)!;
    Object.defineProperty(proto, key, measurePerformance(name)(proto, key, descriptor));
  }

  test("measurePerformance: sync methods return synchronously and are recorded at once", () => {
    class Calc {
      factor = 2;
      double(n: number) {
        return n * this.factor;
      }
      boom() {
        throw new Error("sync boom");
      }
    }
    decorate(Calc.prototype, "double", "api020.double");
    decorate(Calc.prototype, "boom", "api020.boom");
    const calc = new Calc();
    expect(calc.double(21)).toBe(42);
    expect(performanceMonitor.getMetrics("api020.double")).toHaveLength(1);
    expect(() => calc.boom()).toThrow("sync boom");
    expect(performanceMonitor.getMetrics("api020.boom")[0].failed).toBe(true);
  });

  test("measurePerformance: async methods still return a promise and are timed until settled", async () => {
    class Svc {
      async load(ms: number) {
        await new Promise((r) => setTimeout(r, ms));
        return "done";
      }
      async fail() {
        throw new Error("async boom");
      }
    }
    decorate(Svc.prototype, "load", "api020.load");
    decorate(Svc.prototype, "fail", "api020.fail");
    const svc = new Svc();
    const pending = svc.load(20);
    expect(pending).toBeInstanceOf(Promise);
    expect(performanceMonitor.getMetrics("api020.load")).toHaveLength(0);
    await expect(pending).resolves.toBe("done");
    const [metric] = performanceMonitor.getMetrics("api020.load");
    expect(metric.duration).toBeGreaterThanOrEqual(15);
    const failing = svc.fail();
    expect(failing).toBeInstanceOf(Promise);
    await expect(failing).rejects.toThrow("async boom");
    expect(performanceMonitor.getSummary("api020.fail").errorCount).toBe(1);
  });

  test("measurePerformance: disabled monitor calls through", () => {
    class C {
      v() {
        return 1;
      }
    }
    decorate(C.prototype, "v", "api020.disabled");
    performanceMonitor.setEnabled(false);
    try {
      expect(new C().v()).toBe(1);
      expect(performanceMonitor.getMetrics("api020.disabled")).toHaveLength(0);
    } finally {
      performanceMonitor.setEnabled(true);
    }
  });
});
