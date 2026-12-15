import { describe, expect, test, vi } from "vitest";
import type { Locator, Page } from "@playwright/test";
import { assertCurrentUrl, handleRedirect, navigateWithRetry, safeNavigate } from "../src/navigation";
import { waitForAnyCondition, waitForTextInAnyElement } from "../src/waiting";
import { retryAction } from "../src/retry";
import { createError, ERROR_RECOVERY, PlaywrightToolsError, withErrorHandling } from "../src/error-handling";

function createMockPage(url = "https://example.com/dashboard", overrides?: Partial<any>) {
  const page: any = {
    goto: vi.fn().mockResolvedValue(undefined),
    waitForLoadState: vi.fn().mockResolvedValue(undefined),
    waitForSelector: vi.fn().mockResolvedValue(undefined),
    waitForFunction: vi.fn().mockResolvedValue(undefined),
    waitForURL: vi.fn().mockResolvedValue(undefined),
    waitForTimeout: vi.fn().mockResolvedValue(undefined),
    title: vi.fn().mockResolvedValue("Dashboard"),
    url: vi.fn().mockReturnValue(url),
    ...overrides,
  };
  return page as unknown as Page;
}

describe("0.1.9 regressions: navigation, waiting, retry, error handling", () => {
  describe("safeNavigate expectedUrlPattern", () => {
    test("throws when the URL does not match and expect is not passed", async () => {
      const page = createMockPage("https://example.com/login");

      await expect(safeNavigate(page, "/dashboard", { expectedUrlPattern: /\/dashboard/ })).rejects.toThrow(
        /to match \/\\\/dashboard\/, but got "https:\/\/example.com\/login"/,
      );
    });

    test("passes when the URL matches and expect is not passed", async () => {
      const page = createMockPage();

      await expect(safeNavigate(page, "/dashboard", { expectedUrlPattern: /\/dashboard/ })).resolves.toBeUndefined();
    });

    test("a global regex gives the same answer on repeated calls", async () => {
      const page = createMockPage();
      const pattern = /dashboard/g;

      await safeNavigate(page, "/dashboard", { expectedUrlPattern: pattern });
      await expect(safeNavigate(page, "/dashboard", { expectedUrlPattern: pattern })).resolves.toBeUndefined();
    });

    test("still uses expect().toMatch() when expect is passed", async () => {
      const page = createMockPage("https://example.com/login");
      const toMatch = vi.fn();
      const fakeExpect = vi.fn(() => ({ toMatch }));

      await safeNavigate(page, "/dashboard", { expectedUrlPattern: /\/dashboard/ }, fakeExpect);

      expect(fakeExpect).toHaveBeenCalledWith("https://example.com/login");
      expect(toMatch).toHaveBeenCalledWith(/\/dashboard/);
    });
  });

  describe("navigateWithRetry", () => {
    test("retries and finally throws when expectedUrlPattern never matches", async () => {
      const page = createMockPage("https://example.com/login");

      await expect(
        navigateWithRetry(page, "/dashboard", { expectedUrlPattern: /\/dashboard/, maxRetries: 2, retryDelay: 0 }),
      ).rejects.toThrow("to match");

      expect(page.goto).toHaveBeenCalledTimes(3);
      expect(page.waitForTimeout).toHaveBeenCalledWith(0);
    });

    test("passes expect through to safeNavigate", async () => {
      const page = createMockPage();
      const toMatch = vi.fn();
      const fakeExpect = vi.fn(() => ({ toMatch }));

      await navigateWithRetry(page, "/dashboard", { expectedUrlPattern: /\/dashboard/ }, fakeExpect);

      expect(toMatch).toHaveBeenCalledWith(/\/dashboard/);
    });
  });

  describe("assertCurrentUrl", () => {
    test("accepts a glob once waitForURL succeeded", async () => {
      const page = createMockPage("https://example.com/users/42");

      await expect(assertCurrentUrl(page, "**/users/*", { timeout: 1000 })).resolves.toBeUndefined();
      expect(page.waitForURL).toHaveBeenCalledWith("**/users/*", { timeout: 1000 });
    });

    test("accepts a relative URL once waitForURL succeeded", async () => {
      const page = createMockPage("https://example.com/dashboard");

      await expect(assertCurrentUrl(page, "/dashboard", { timeout: 1000 })).resolves.toBeUndefined();
    });

    test("propagates a waitForURL timeout", async () => {
      const page = createMockPage("https://example.com/a", {
        waitForURL: vi.fn().mockRejectedValue(new Error("Timeout 1000ms exceeded")),
      });

      await expect(assertCurrentUrl(page, "/b", { timeout: 1000 })).rejects.toThrow("Timeout");
    });

    test.each([
      ["/dashboard", "https://example.com/dashboard"],
      ["dashboard", "https://example.com/dashboard"],
      ["/search?q=a", "https://example.com/search?q=a"],
      ["**/dashboard", "https://example.com/dashboard"],
      ["**/users/*", "https://example.com/users/42"],
      ["https://example.com/users/*", "https://example.com/users/42"],
      ["/users/*", "https://example.com/users/42"],
      ["https://example.com/dashboard", "https://example.com/dashboard"],
    ])("without timeout, %s matches %s", async (expected, current) => {
      await expect(assertCurrentUrl(createMockPage(current), expected)).resolves.toBeUndefined();
    });

    test.each([
      ["/dashboard", "https://example.com/dashboard/extra"],
      ["/users/*", "https://example.com/users/42/edit"],
      ["https://example.com/users/*", "https://other.com/users/42"],
      ["https://example.com/dashboard", "https://example.com/dashboard?x=1"],
      ["https://example.com", "https://example.com/"],
      ["/a.b", "https://example.com/aXb"],
    ])("without timeout, %s does not match %s", async (expected, current) => {
      await expect(assertCurrentUrl(createMockPage(current), expected)).rejects.toThrow("Expected current URL");
    });

    test("a relative URL is not resolved against an opaque origin", async () => {
      await expect(assertCurrentUrl(createMockPage("about:blank"), "/dashboard")).rejects.toThrow(
        "Expected current URL",
      );
    });
  });

  describe("handleRedirect", () => {
    test("accepts a glob fromUrl once waitForURL succeeded", async () => {
      const page = createMockPage("https://example.com/login?next=1");

      await expect(
        handleRedirect(page, { fromUrl: "**/login*", toUrl: "**/dashboard", timeout: 1000 }),
      ).resolves.toBeUndefined();
      expect(page.waitForURL).toHaveBeenCalledTimes(2);
    });

    test("accepts a relative fromUrl without timeout", async () => {
      const page = createMockPage("https://example.com/login");

      await expect(handleRedirect(page, { fromUrl: "/login", toUrl: "/dashboard" })).resolves.toBeUndefined();
    });
  });

  describe("waitForTextInAnyElement", () => {
    test("respects the timeout when a locator would wait (uses allTextContents, not textContent)", async () => {
      const blocking = {
        allTextContents: vi.fn().mockResolvedValue([]),
        textContent: vi.fn(() => new Promise(() => {})),
      } as unknown as Locator;
      const started = Date.now();

      await expect(waitForTextInAnyElement([blocking], "x", { timeout: 150 })).rejects.toThrow("within 150ms");

      expect(Date.now() - started).toBeLessThan(1000);
      expect((blocking as any).textContent).not.toHaveBeenCalled();
    });

    test("finds text in a locator that matches several elements and returns that element", async () => {
      const nth = vi.fn((i: number) => ({ nthIndex: i }));
      const multi = { allTextContents: vi.fn().mockResolvedValue(["a", "b needle", "c"]), nth } as unknown as Locator;

      const result = await waitForTextInAnyElement([multi], "needle", { timeout: 500 });

      expect(nth).toHaveBeenCalledWith(1);
      expect(result).toEqual({ nthIndex: 1 });
    });

    test("returns the locator itself when it matches one element", async () => {
      const single = { allTextContents: vi.fn().mockResolvedValue(["needle"]), nth: vi.fn() } as unknown as Locator;

      await expect(waitForTextInAnyElement([single], "needle", { timeout: 500 })).resolves.toBe(single);
    });

    test("timeout: 0 is not replaced by the 30s default", async () => {
      const locator = { allTextContents: vi.fn().mockResolvedValue(["nope"]) } as unknown as Locator;
      const started = Date.now();

      await expect(waitForTextInAnyElement([locator], "x", { timeout: 0 })).rejects.toThrow("within 10ms");
      expect(Date.now() - started).toBeLessThan(1000);
    });

    test("bounds textContent() by the remaining time for locators without allTextContents", async () => {
      const locator = { textContent: vi.fn().mockResolvedValue("nope") } as unknown as Locator;

      await expect(waitForTextInAnyElement([locator], "x", { timeout: 50 })).rejects.toThrow("within 50ms");
      const [arg] = (locator as any).textContent.mock.calls[0];
      expect(arg.timeout).toBeGreaterThan(0);
      expect(arg.timeout).toBeLessThanOrEqual(50);
    });
  });

  describe("waitForAnyCondition", () => {
    test("timeout: 0 is honoured", async () => {
      const started = Date.now();

      await expect(waitForAnyCondition([() => new Promise<void>(() => {})], { timeout: 0 })).rejects.toThrow(
        "None of the conditions were met within 0ms",
      );
      expect(Date.now() - started).toBeLessThan(1000);
    });

    test("rejects early with all causes when every condition fails", async () => {
      const first = new Error("fail1");
      const started = Date.now();

      const error: any = await waitForAnyCondition([() => Promise.reject(first), () => Promise.reject("fail2")], {
        timeout: 5000,
      }).catch((e) => e);

      expect(Date.now() - started).toBeLessThan(1000);
      expect(error).toBeInstanceOf(Error);
      expect(error.message).toContain("None of the conditions were met within 5000ms");
      expect(error.message).toContain("[0] fail1");
      expect(error.message).toContain("[1] fail2");
      expect(error.errors).toEqual([first, "fail2"]);
      if (typeof (globalThis as any).AggregateError === "function") {
        expect(error).toBeInstanceOf((globalThis as any).AggregateError);
      }
    });

    test("a synchronous throw counts as a failed condition", async () => {
      const error: any = await waitForAnyCondition([
        () => {
          throw new Error("sync");
        },
      ]).catch((e) => e);

      expect(error.errors).toHaveLength(1);
      expect(error.message).toContain("sync");
    });

    test("timeout message lists the conditions that failed", async () => {
      const error: any = await waitForAnyCondition(
        [() => Promise.reject(new Error("broken")), () => new Promise<void>(() => {})],
        { timeout: 50 },
      ).catch((e) => e);

      expect(error.message).toBe("None of the conditions were met within 50ms. Failed conditions: [0] broken");
      expect(error.errors).toHaveLength(1);
    });

    test("resolves with the index of a later success after an earlier failure", async () => {
      await expect(
        waitForAnyCondition([() => Promise.reject(new Error("x")), () => Promise.resolve()], { timeout: 1000 }),
      ).resolves.toBe(1);
    });
  });

  describe("retryAction", () => {
    test("default multiplier keeps the 1x, 2x, 4x delay sequence", async () => {
      vi.spyOn(Math, "random").mockReturnValue(0);
      const timeoutSpy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void) => {
        fn();
        return 0;
      }) as any);
      try {
        const action = vi.fn().mockRejectedValue(new Error("fail"));
        await expect(retryAction(action, { maxRetries: 3, baseDelay: 100, maxDelay: 10000 })).rejects.toThrow();
        expect(timeoutSpy.mock.calls.map((c) => c[1])).toEqual([100, 200, 400]);
      } finally {
        vi.restoreAllMocks();
      }
    });

    test("backoffMultiplier changes the delay sequence", async () => {
      vi.spyOn(Math, "random").mockReturnValue(0);
      const timeoutSpy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void) => {
        fn();
        return 0;
      }) as any);
      try {
        const action = vi.fn().mockRejectedValue(new Error("fail"));
        await expect(
          retryAction(action, { maxRetries: 3, baseDelay: 100, maxDelay: 10000, backoffMultiplier: 3 }),
        ).rejects.toThrow();
        expect(timeoutSpy.mock.calls.map((c) => c[1])).toEqual([100, 300, 900]);
      } finally {
        vi.restoreAllMocks();
      }
    });

    test("onRetry is called (and awaited) before each retry with the retry number and error", async () => {
      const calls: [number, string][] = [];
      const action = vi.fn().mockRejectedValueOnce(new Error("e1")).mockRejectedValueOnce("e2").mockResolvedValue("ok");

      const result = await retryAction(action, {
        maxRetries: 3,
        baseDelay: 0,
        onRetry: async (attempt, error) => {
          await Promise.resolve();
          calls.push([attempt, error.message]);
        },
      });

      expect(result).toBe("ok");
      expect(calls).toEqual([
        [1, "e1"],
        [2, "e2"],
      ]);
    });

    test("baseDelay: 0 adds no jitter", async () => {
      const timeoutSpy = vi.spyOn(globalThis, "setTimeout");
      try {
        const action = vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValue("ok");
        await expect(retryAction(action, { maxRetries: 1, baseDelay: 0 })).resolves.toBe("ok");
        expect(timeoutSpy).not.toHaveBeenCalled();
      } finally {
        vi.restoreAllMocks();
      }
    });
  });

  describe("withErrorHandling", () => {
    test("keeps the original error as cause and the requested code", async () => {
      const original = new Error("boom");

      const error: any = await withErrorHandling(() => Promise.reject(original), "NAVIGATION_FAILED").catch((e) => e);

      expect(error).toBeInstanceOf(PlaywrightToolsError);
      expect(error.code).toBe("NAVIGATION_FAILED");
      expect(error.message).toBe("boom");
      expect(error.cause).toBe(original);
    });

    test("uses String(error) as the message for non-Error throws", async () => {
      const error: any = await withErrorHandling(() => Promise.reject("plain string"), "TIMEOUT_EXCEEDED").catch(
        (e) => e,
      );

      expect(error.message).toBe("plain string");
      expect(error.cause).toBe("plain string");
      expect(error.code).toBe("TIMEOUT_EXCEEDED");
    });
  });

  describe("ERROR_RECOVERY.timeoutExceeded", () => {
    test("passes reducedTimeout to the operation on retry", async () => {
      const operation = vi
        .fn()
        .mockRejectedValueOnce(createError("Timeout", "TIMEOUT_EXCEEDED"))
        .mockResolvedValueOnce("ok");

      await expect(ERROR_RECOVERY.timeoutExceeded(operation, 5000, 2000)).resolves.toBe("ok");

      expect(operation).toHaveBeenNthCalledWith(1);
      expect(operation).toHaveBeenNthCalledWith(2, 2000);
    });

    test("still accepts a zero-argument operation", async () => {
      const zeroArg = async () => "ok";

      await expect(ERROR_RECOVERY.timeoutExceeded(zeroArg, 5000, 2000)).resolves.toBe("ok");
    });
  });
});
