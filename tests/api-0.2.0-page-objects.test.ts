import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Locator, Page } from "@playwright/test";
import {
  createPageObject,
  withComponents,
  type PageObject,
  type PageObjectCleanupOptions,
  type PageObjectLocatorFactories,
} from "../src/page-objects";
import {
  createEnhancedLocator,
  extendPage,
  getOriginalLocator,
  isEnhancedLocator,
  type CustomLocatorMethod,
  type EnhancedLocator,
  type EnhancedPage,
  type TypedEnhancedLocator,
} from "../src/locator-decorator";
import { configureTools, resetToolsConfig } from "../src/config";
import { safeNavigate, waitForPageIdle } from "../src/navigation";
import { safeClick, safeFill } from "../src/interactions";
import { isElementEnabled } from "../src/element-queries";
import { retryAction } from "../src/retry";
import { handleStorage } from "../src/storage";
import { waitForNetworkRequest } from "../src/network";
import { handleDialog } from "../src/dialogs";

vi.mock("../src/navigation", () => ({
  safeNavigate: vi.fn(async () => undefined),
  waitForPageIdle: vi.fn(async () => undefined),
}));

vi.mock("../src/waiting", () => ({
  measureTime: vi.fn(async (operation: () => Promise<unknown>, name: string) => ({
    result: await operation(),
    duration: 1,
    name,
  })),
  waitForTextInAnyElement: vi.fn(),
  waitForAnyCondition: vi.fn(),
}));

vi.mock("../src/interactions", () => ({
  safeClick: vi.fn(async () => true),
  safeFill: vi.fn(async () => true),
  fillForm: vi.fn(async () => undefined),
}));

vi.mock("../src/element-queries", () => ({
  waitForElements: vi.fn(),
  elementExists: vi.fn(async () => true),
  getTextsFromElements: vi.fn(),
  getAttributesFromElements: vi.fn(),
  isElementEnabled: vi.fn(async () => true),
  extractElementData: vi.fn(),
  waitForVisibleWithRetry: vi.fn(),
  scrollToElement: vi.fn(),
}));

vi.mock("../src/retry", () => ({
  retryAction: vi.fn(async (action: () => Promise<unknown>) => action()),
}));

vi.mock("../src/storage", () => ({ handleStorage: vi.fn(async () => undefined) }));
vi.mock("../src/network", () => ({ waitForNetworkRequest: vi.fn(async () => ({})) }));
vi.mock("../src/dialogs", () => ({ handleDialog: vi.fn(async () => null) }));
vi.mock("../src/screenshots", () => ({ takeTimestampedScreenshot: vi.fn(), debugScreenshot: vi.fn() }));
vi.mock("../src/accessibility", () => ({ checkAccessibility: vi.fn() }));
vi.mock("../src/tables", () => ({ extractTableData: vi.fn() }));
vi.mock("../src/advanced-interactions", () => ({
  pressKeyCombo: vi.fn(),
  dragAndDrop: vi.fn(),
  handleFileUpload: vi.fn(),
}));

function createMockPage() {
  const locator = { kind: "locator" } as unknown as Locator;
  return {
    reload: vi.fn(async () => null),
    goBack: vi.fn(async () => null),
    goForward: vi.fn(async () => null),
    waitForLoadState: vi.fn(async () => undefined),
    waitForSelector: vi.fn(async () => null),
    locator: vi.fn(() => locator),
    getByRole: vi.fn(() => locator),
    getByText: vi.fn(() => locator),
    getByLabel: vi.fn(() => locator),
    getByTestId: vi.fn(() => locator),
    getByPlaceholder: vi.fn(() => locator),
    getByAltText: vi.fn(() => locator),
    getByTitle: vi.fn(() => locator),
  };
}

const someLocator = { kind: "target" } as unknown as Locator;

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  resetToolsConfig();
});

describe("page object: default timeout (configureTools)", () => {
  test("without configuration the default stays 30000", async () => {
    const po = createPageObject(createMockPage() as unknown as Page, "/x");

    await po.waitForReady();
    await po.navigate();
    await po.safeClick(someLocator);

    expect(waitForPageIdle).toHaveBeenCalledWith(expect.anything(), { timeout: 30000 });
    expect(vi.mocked(safeNavigate).mock.calls[0][2]).toEqual({ timeout: 30000 });
    expect(safeClick).toHaveBeenCalledWith(someLocator, { timeout: 30000 });
  });

  test("configureTools changes the default, read at call time (also for page objects made earlier)", async () => {
    const po = createPageObject(createMockPage() as unknown as Page, "/x");
    configureTools({ defaultTimeout: 1234 });

    await po.waitForReady();
    await po.safeFill(someLocator, "text");
    await po.waitForNetworkRequest("/api");
    await po.elementExists(someLocator);

    expect(waitForPageIdle).toHaveBeenCalledWith(expect.anything(), { timeout: 1234 });
    expect(safeFill).toHaveBeenCalledWith(someLocator, "text", { timeout: 1234 });
    expect(vi.mocked(waitForNetworkRequest).mock.calls[0][2]).toEqual({ timeout: 1234 });
  });

  test("createPageObject's own defaultTimeout wins over configureTools", async () => {
    configureTools({ defaultTimeout: 1234 });
    const po = createPageObject(createMockPage() as unknown as Page, "/x", { defaultTimeout: 500 });

    await po.waitForReady();
    await po.validateElementsEnabled([someLocator]);

    expect(waitForPageIdle).toHaveBeenCalledWith(expect.anything(), { timeout: 500 });
    expect(isElementEnabled).toHaveBeenCalledWith(someLocator, { timeout: 500 });
  });

  test("an explicit timeout on the call wins over both", async () => {
    configureTools({ defaultTimeout: 1234 });
    const po = createPageObject(createMockPage() as unknown as Page, "/x", { defaultTimeout: 500 });

    await po.waitForReady(42);
    expect(waitForPageIdle).toHaveBeenCalledWith(expect.anything(), { timeout: 42 });
  });
});

describe("page object: wrappers accept the helpers' full options", () => {
  test("handleDialog forwards promptText, timeout, requireDialog and a string expectedMessage", async () => {
    const page = createMockPage();
    const po = createPageObject(page as unknown as Page, "/x");
    const action = async () => undefined;
    const options = { accept: true, promptText: "hi", timeout: 250, requireDialog: true, expectedMessage: "Sure?" };

    await po.handleDialog(action, options);

    expect(handleDialog).toHaveBeenCalledWith(page, action, options);
  });

  test("waitForNetworkRequest accepts a RegExp", async () => {
    const page = createMockPage();
    const po = createPageObject(page as unknown as Page, "/x");

    await po.waitForNetworkRequest(/\/api\/users/, { method: "POST", status: 201 });

    expect(waitForNetworkRequest).toHaveBeenCalledWith(page, /\/api\/users/, {
      method: "POST",
      status: 201,
      timeout: 30000,
    });
  });

  test("safeClick / safeFill forward force, catchErrors and onError; retries stays a wrapper option", async () => {
    const po = createPageObject(createMockPage() as unknown as Page, "/x");
    const onError = vi.fn();

    await po.safeClick(someLocator, { force: true, catchErrors: true, onError, retries: 2 });
    await po.safeFill(someLocator, "v", { force: true, catchErrors: true, onError, timeout: 10 });

    expect(safeClick).toHaveBeenCalledWith(someLocator, { force: true, catchErrors: true, onError, timeout: 30000 });
    expect(retryAction).toHaveBeenCalledWith(expect.any(Function), { maxRetries: 2 });
    expect(safeFill).toHaveBeenCalledWith(someLocator, "v", { force: true, catchErrors: true, onError, timeout: 10 });
  });
});

describe("page object: destructuring and dynamic dispatch", () => {
  test("methods that use other methods work when destructured", async () => {
    const page = createMockPage();
    const po = createPageObject(page as unknown as Page, "/x", { baseUrl: "/x" });
    const { reload, goBack, goForward, refresh, measurePageLoad, cleanup, first, last, nth, extend } = po;

    await reload();
    await goBack();
    await goForward();
    await refresh();
    const measured = await measurePageLoad();
    await cleanup();
    first();
    last();
    nth(2);
    const extended = extend({ extra: 1 });

    expect(waitForPageIdle).toHaveBeenCalledTimes(4);
    expect(measured.name).toBe("page-load-/x");
    expect(safeNavigate).toHaveBeenCalledTimes(1);
    expect(handleStorage).toHaveBeenCalledWith(page, "clear", undefined, undefined, "local");
    expect(page.locator.mock.calls.map((c: unknown[]) => c[0])).toEqual([
      ":first-child",
      ":last-child",
      ":nth-child(3)",
    ]);
    expect(extended).toBe(po);
    expect(extended.extra).toBe(1);
  });

  test("a waitForReady replaced on the object is used by other methods, destructured or not", async () => {
    const po = createPageObject(createMockPage() as unknown as Page, "/x");
    const replacement = vi.fn(async () => undefined);
    po.waitForReady = replacement;

    await po.reload();
    const { refresh, goBack } = po;
    await refresh();
    await goBack();

    expect(replacement).toHaveBeenCalledTimes(3);
    expect(waitForPageIdle).not.toHaveBeenCalled();
  });

  test("a waitForReady replaced with extend() is used by other methods, destructured or not", async () => {
    const po = createPageObject(createMockPage() as unknown as Page, "/x");
    const replacement = vi.fn(async () => undefined);
    const extended = po.extend({ waitForReady: replacement });
    const { goForward } = po;

    await extended.reload();
    await goForward();

    expect(replacement).toHaveBeenCalledTimes(2);
    expect(waitForPageIdle).not.toHaveBeenCalled();
  });

  test("a replaced navigate is what measurePageLoad measures", async () => {
    const po = createPageObject(createMockPage() as unknown as Page, "/x");
    const navigate = vi.fn(async () => undefined);
    po.navigate = navigate;
    const { measurePageLoad } = po;

    await measurePageLoad();

    expect(navigate).toHaveBeenCalledTimes(1);
    expect(safeNavigate).not.toHaveBeenCalled();
  });

  test("a copy made with spread keeps calling its own methods (this-dispatch as in 0.1.x)", async () => {
    const po = createPageObject(createMockPage() as unknown as Page, "/x");
    const replacement = vi.fn(async () => undefined);
    const copy = { ...po, waitForReady: replacement };

    await copy.reload();

    expect(replacement).toHaveBeenCalledTimes(1);
  });

  test("getBy* factories work when destructured and pass arguments through", () => {
    const page = createMockPage();
    const { getByRole, getByText, getByLabel, getByPlaceholder, getByAltText, getByTitle } = createPageObject(
      page as unknown as Page,
      "/x",
    );

    getByRole("button", { name: "Save" });
    getByText("Hello", { exact: true });
    getByLabel(/Email/);
    getByPlaceholder("Search");
    getByAltText("Logo");
    getByTitle("Tip");

    expect(page.getByRole).toHaveBeenCalledWith("button", { name: "Save" });
    expect(page.getByText).toHaveBeenCalledWith("Hello", { exact: true });
    expect(page.getByLabel).toHaveBeenCalledWith(/Email/, undefined);
    expect(page.getByTitle).toHaveBeenCalledWith("Tip", undefined);
  });
});

describe("page object: navigate and measureNavigate", () => {
  test("navigate returns nothing without performance monitoring; measureNavigate always measures", async () => {
    const po = createPageObject(createMockPage() as unknown as Page, "/x");

    expect(await po.navigate()).toBeUndefined();
    const measured = await po.measureNavigate({ waitUntil: "load", timeout: 99 });

    expect(measured).toEqual({ result: undefined, duration: 1, name: "navigate-/x" });
    expect(vi.mocked(safeNavigate).mock.calls[1][2]).toEqual({ waitUntil: "load", timeout: 99 });
  });

  test("with enablePerformanceMonitoring both return the measured shape (measureNavigate is not double-wrapped)", async () => {
    const po = createPageObject(createMockPage() as unknown as Page, "/x", { enablePerformanceMonitoring: true });

    expect(await po.navigate()).toEqual({ result: undefined, duration: 1, name: "navigate-/x" });
    expect(await po.measureNavigate()).toEqual({ result: undefined, duration: 1, name: "navigate-/x" });
  });
});

describe("page object: deprecated methods keep their behaviour", () => {
  test("waitForSelector still calls page.waitForSelector with the default timeout", async () => {
    const page = createMockPage();
    const po = createPageObject(page as unknown as Page, "/x");

    await po.waitForSelector("#a");

    expect(page.waitForSelector).toHaveBeenCalledWith("#a", { timeout: 30000 });
  });
});

describe("page object: cleanup options", () => {
  test("default without options.baseUrl: waits for networkidle, does not clear storage", async () => {
    const page = createMockPage();
    await createPageObject(page as unknown as Page, "/x").cleanup();

    expect(page.waitForLoadState).toHaveBeenCalledWith("networkidle");
    expect(handleStorage).not.toHaveBeenCalled();
  });

  test("default with options.baseUrl: waits for networkidle and clears storage", async () => {
    const page = createMockPage();
    await createPageObject(page as unknown as Page, "/x", { baseUrl: "http://x" }).cleanup();

    expect(page.waitForLoadState).toHaveBeenCalledWith("networkidle");
    expect(handleStorage).toHaveBeenCalledWith(page, "clear", undefined, undefined, "local");
  });

  test("clearStorage and waitForNetworkIdle override the defaults", async () => {
    const page = createMockPage();
    await createPageObject(page as unknown as Page, "/x").cleanup({ clearStorage: true, waitForNetworkIdle: false });

    expect(page.waitForLoadState).not.toHaveBeenCalled();
    expect(handleStorage).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    await createPageObject(page as unknown as Page, "/x", { baseUrl: "http://x" }).cleanup({ clearStorage: false });
    expect(page.waitForLoadState).toHaveBeenCalledWith("networkidle");
    expect(handleStorage).not.toHaveBeenCalled();
  });
});

describe("page object: PageObject type", () => {
  test("withComponents accepts a value typed as PageObject", () => {
    const po: PageObject = createPageObject(createMockPage() as unknown as Page, "/x");
    const withParts = withComponents(po, (p: PageObject) => ({ url: p.baseUrl }));

    expect(withParts.components.url).toBe("/x");
  });
});

describe("locator-decorator 0.2.0", () => {
  function createMockLocator() {
    return {
      click: vi.fn(),
      fill: vi.fn(),
      waitFor: vi.fn(),
      isEnabled: vi.fn(async () => true),
      isVisible: vi.fn(async () => false),
      evaluate: vi.fn(async () => false),
    };
  }

  test("isEnabledAndVisible uses isElementEnabled with the 5000 ms default, or the given timeout", async () => {
    const original = createMockLocator();
    const enhanced = createEnhancedLocator(original as unknown as Locator);

    expect(await enhanced.isEnabledAndVisible()).toBe(true);
    expect(isElementEnabled).toHaveBeenLastCalledWith(original);
    await enhanced.isEnabledAndVisible({ timeout: 0 });
    expect(isElementEnabled).toHaveBeenLastCalledWith(original, { timeout: 0 });
  });

  test("deprecated isEnabled forwards options.timeout (it was ignored) and keeps the call shape without it", async () => {
    const original = createMockLocator();
    const enhanced = createEnhancedLocator(original as unknown as Locator);

    await enhanced.isEnabled();
    expect(vi.mocked(isElementEnabled).mock.calls[0]).toEqual([original]);
    await enhanced.isEnabled({ timeout: 750 });
    expect(vi.mocked(isElementEnabled).mock.calls[1]).toEqual([original, { timeout: 750 }]);
  });

  test("isEnhancedLocator is true for any locator from createEnhancedLocator, even with enableEnhancedMethods: false", () => {
    const original = createMockLocator();
    const bare = createEnhancedLocator(original as unknown as Locator, { enableEnhancedMethods: false });

    expect(isEnhancedLocator(bare)).toBe(true);
    expect(isEnhancedLocator(original)).toBe(false);
    // Fallback heuristic still recognises objects not made by this copy of the library.
    expect(isEnhancedLocator({ safeClick: () => undefined })).toBe(true);
  });

  test("getOriginalLocator unwraps through the registry, including disabled and double-enhanced locators", () => {
    const original = createMockLocator() as unknown as Locator;
    const bare = createEnhancedLocator(original, { enableEnhancedMethods: false });
    const double = createEnhancedLocator(createEnhancedLocator(original));

    expect(getOriginalLocator(bare)).toBe(original);
    expect(getOriginalLocator(double)).toBe(original);
  });

  test("waitForEnabled follows configureTools' default timeout", async () => {
    configureTools({ defaultTimeout: 50 });
    const enhanced = createEnhancedLocator(createMockLocator() as unknown as Locator);

    await expect(enhanced.waitForEnabled()).rejects.toThrow("Timed out after 50ms waiting for element to be enabled");
  });

  test("extendPage<EnhancedPage> returns enhanced locators", () => {
    const original = createMockLocator();
    const page = { locator: vi.fn(() => original) } as unknown as Page;

    const enhancedPage = extendPage<EnhancedPage>(page);
    const button = enhancedPage.locator("button");

    expect(isEnhancedLocator(button)).toBe(true);
    expect(getOriginalLocator(button)).toBe(original);
  });
});

/**
 * Compile-only type assertions. Never executed; checked by
 * `tsc --noEmit` on this file (the vitest run does not type-check).
 */
export async function _typeAssertions(page: Page, locator: Locator) {
  const po = createPageObject(page, "/x");

  // 0.1.x calls still compile
  po.getByRole("button" as any, { anything: true } as any);
  po.getByText("x", { whatever: 1 });
  await po.safeClick(locator, { timeout: 1, retries: 2 });
  await po.handleDialog(async () => undefined, { accept: false, expectedMessage: /x/ });
  await po.waitForNetworkRequest("/api", { method: "GET", status: 200, timeout: 5 });
  await po.cleanup();
  const navResult: void | { result: void; duration: number; name: string } = await po.navigate();
  void navResult;

  // New typed overloads and options
  po.getByRole("button", { name: "Save", exact: true });
  po.getByLabel("Email", { exact: true });
  await po.safeClick(locator, { force: true, catchErrors: true, onError: (e: Error, ctx: string) => void [e, ctx] });
  await po.safeFill(locator, "x", { trial: true, noWaitAfter: true });
  await po.handleDialog(async () => undefined, { promptText: "a", requireDialog: true, expectedMessage: "exact" });
  await po.waitForNetworkRequest(/api/);
  const measured: { result: void; duration: number; name: string } = await po.measureNavigate();
  void measured;
  const cleanupOptions: PageObjectCleanupOptions = { clearStorage: true, waitForNetworkIdle: false };
  await po.cleanup(cleanupOptions);
  const factories: PageObjectLocatorFactories = po;
  void factories;
  const typed: PageObject = po;
  withComponents(typed, () => ({}));

  // Locator decorator
  const enhanced: EnhancedLocator = createEnhancedLocator(locator);
  await enhanced.isEnabled({ timeout: 1 });
  await enhanced.isEnabledAndVisible({ timeout: 1 });
  const anyMethod: unknown = enhanced.someCustomMethod; // index signature kept by default
  void anyMethod;
  type Custom = { highlight(): Promise<void> };
  const withCustom: EnhancedLocator<Custom> = createEnhancedLocator<Custom>(locator);
  void withCustom;
  const strict = createEnhancedLocator(locator) as TypedEnhancedLocator<Custom>;
  await strict.highlight();
  // @ts-expect-error no index signature on TypedEnhancedLocator
  await strict.hightlight();
  const method: CustomLocatorMethod<Custom> = async function () {
    await this.safeClick();
  };
  void method;
  const untyped = extendPage(page); // still any
  untyped.anything.goes();
  const typedPage: EnhancedPage = extendPage<EnhancedPage>(page);
  const fromTyped: EnhancedLocator = typedPage.getByRole("button", { name: "x" });
  await fromTyped.safeClick();
  const asPage: Page = typedPage;
  void asPage;
}
