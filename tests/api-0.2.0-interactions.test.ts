import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import type { Locator, Page } from "@playwright/test";
import { configureTools, resetToolsConfig } from "../src/config";
import { dragAndDrop, handleFileUpload, pressKeyCombo } from "../src/advanced-interactions";
import { extractElementData, scrollToElement, waitForVisibleWithRetry } from "../src/element-queries";
import { handleDialog } from "../src/dialogs";
import { extractTableData } from "../src/tables";
import { checkAccessibility } from "../src/accessibility";
import { debugScreenshot, takeTimestampedScreenshot } from "../src/screenshots";
import { testDispatcher } from "../src/test-utils";
import type {
  AccessibilityData,
  DialogOptions,
  DragDropOptions,
  ElementData,
  FileUploadOptions,
  KeyboardComboOptions,
  ScreenshotOptions,
  ScrollOptions,
  TestConfig,
} from "../src/types";

// ---------------------------------------------------------------------------------------------
// Compile-only checks: never executed, but `tsc` on this file proves the overloads and types.
// ---------------------------------------------------------------------------------------------
async function typeChecks(table: Locator, page: Page, locator: Locator): Promise<void> {
  // extractTableData overloads
  const arrayRows: string[][] = await extractTableData(table, { format: "array" });
  const arrayWithHeader: string[][] = await extractTableData(table, { format: "array", includeHeaderRow: true });
  const arrayTransformed: unknown[][] = await extractTableData(table, {
    format: "array",
    transformCell: (text) => Number(text),
  });
  const objects: Record<string, string>[] = await extractTableData(table);
  const objectsExplicit: Record<string, string>[] = await extractTableData(table, { format: "object" });
  const objectsHeaders: Record<string, string>[] = await extractTableData(table, { normalizeHeaders: true });
  const objectsTransformed: Record<string, unknown>[] = await extractTableData(table, {
    transformCell: (text) => text.length,
  });
  // An options value typed as the whole options type still gets the old union.
  const loose: Parameters<typeof extractTableData>[1] = {};
  const union: unknown[][] | Record<string, unknown>[] = await extractTableData(table, loose);
  // @ts-expect-error array format does not give objects
  const wrong: Record<string, string>[] = await extractTableData(table, { format: "array" });

  // handleDialog accepts actions that resolve to a value
  await handleDialog(page, () => page.evaluate(() => 42));
  await handleDialog(page, async () => {});
  const dialogOptions: DialogOptions = { accept: false, timeout: 500, requireDialog: true, expectedMessage: /x/ };
  await handleDialog(page, () => locator.click(), dialogOptions);

  // Named option types are accepted by the helpers
  const combo: KeyboardComboOptions = { delay: 10, element: locator };
  await pressKeyCombo(page, "Control+A", combo);
  const drag: DragDropOptions = { steps: 2, sourcePosition: { x: 1, y: 2 }, targetPosition: { x: 3, y: 4 } };
  await dragAndDrop(locator, locator, drag);
  const upload: FileUploadOptions = { uploadTimeout: 10, maxFileSize: 100, waitForUpload: true };
  await handleFileUpload(locator, ["a.txt"], upload);
  const scroll: ScrollOptions = { behavior: "auto" };
  await scrollToElement(locator, scroll);
  await scrollToElement(locator, { behavior: "instant" });
  const shot: ScreenshotOptions = { type: "jpeg", quality: 50, fullPage: false };
  const shotPath: string = await takeTimestampedScreenshot(page, "x", shot);
  await debugScreenshot(page, "x", { annotations: ["a"], type: "jpeg" });

  // Accessibility / element data result types
  const a11y: AccessibilityData = await checkAccessibility(locator, { checkExpanded: true, checkChecked: true });
  const name: string | undefined = a11y.accessibleName;
  const description: string | null | undefined = a11y.accessibleDescription;
  const data: ElementData = await extractElementData(locator, {
    includeStyles: ["color"],
    includeComputedStyles: true,
  });
  const color: string = data["style_color"];
  const id: unknown = data["id"];
  const computed: Record<string, string> | undefined = data.computedStyles;

  // testDispatcher: TestConfig is the default entry type
  const entries: TestConfig[] = [{ name: "a" }, { name: "b", runOnly: true }];
  const selected: TestConfig[] = testDispatcher(entries, { forbidRunOnly: false });

  void [arrayRows, arrayWithHeader, arrayTransformed, objects, objectsExplicit, objectsHeaders, objectsTransformed];
  void [union, wrong, shotPath, name, description, color, id, computed, selected];
}
void typeChecks;

// ---------------------------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------------------------
function mockTable(rows: string[][]) {
  const rowLocator = (cells: string[]) => ({
    locator: vi.fn().mockReturnValue({
      count: vi.fn().mockResolvedValue(cells.length),
      nth: vi.fn((i: number) => ({ textContent: vi.fn().mockResolvedValue(cells[i]) })),
    }),
  });
  return {
    locator: vi.fn().mockReturnValue({
      count: vi.fn().mockResolvedValue(rows.length),
      first: vi.fn(() => rowLocator(rows[0])),
      nth: vi.fn((i: number) => rowLocator(rows[i])),
    }),
  } as unknown as Locator;
}

afterEach(() => {
  resetToolsConfig();
  vi.restoreAllMocks();
});

describe("default timeout follows configureTools", () => {
  it("waitForVisibleWithRetry uses the configured default and an explicit timeout wins", async () => {
    const locator = { waitFor: vi.fn().mockResolvedValue(undefined) } as unknown as Locator;

    await waitForVisibleWithRetry(locator, { retries: 0 });
    const defaultTimeout = (locator.waitFor as any).mock.calls[0][0].timeout;
    expect(defaultTimeout).toBeLessThanOrEqual(30000);
    expect(defaultTimeout).toBeGreaterThan(29000);

    configureTools({ defaultTimeout: 1200 });
    await waitForVisibleWithRetry(locator, { retries: 0 });
    const configured = (locator.waitFor as any).mock.calls[1][0].timeout;
    expect(configured).toBeLessThanOrEqual(1200);
    expect(configured).toBeGreaterThan(1000);

    await waitForVisibleWithRetry(locator, { retries: 0, timeout: 5000 });
    const explicit = (locator.waitFor as any).mock.calls[2][0].timeout;
    expect(explicit).toBeGreaterThan(4000);
    expect(explicit).toBeLessThanOrEqual(5000);
  });

  it("handleFileUpload waits uploadTimeout ?? the configured default for indicators to disappear", async () => {
    const waitFor = vi.fn().mockResolvedValue(undefined);
    const page = { locator: vi.fn().mockReturnValue({ first: () => ({ waitFor }) }) };
    const input = { setInputFiles: vi.fn().mockResolvedValue(undefined), page: () => page } as unknown as Locator;
    const hiddenTimeouts = () =>
      waitFor.mock.calls.filter(([opts]) => opts.state === "hidden").map(([opts]) => opts.timeout as number);

    await handleFileUpload(input, ["a.txt"], { waitForUpload: true });
    expect(hiddenTimeouts().every((t) => t === 30000)).toBe(true);

    waitFor.mockClear();
    configureTools({ defaultTimeout: 4321 });
    await handleFileUpload(input, ["a.txt"], { waitForUpload: true });
    expect(hiddenTimeouts().length).toBeGreaterThan(0);
    expect(hiddenTimeouts().every((t) => t === 4321)).toBe(true);

    waitFor.mockClear();
    await handleFileUpload(input, ["a.txt"], { waitForUpload: true, uploadTimeout: 77 });
    expect(hiddenTimeouts().every((t) => t === 77)).toBe(true);
  });
});

describe("handleFileUpload maxFileSize", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "pwt-upload-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("throws before uploading when a file is too large, and uploads when all fit", async () => {
    const small = join(dir, "small.txt");
    const big = join(dir, "big.txt");
    writeFileSync(small, "12345");
    writeFileSync(big, "x".repeat(100));
    const input = { setInputFiles: vi.fn().mockResolvedValue(undefined) } as unknown as Locator;

    await expect(handleFileUpload(input, [small, big], { maxFileSize: 50 })).rejects.toThrow(/big\.txt is 100 bytes/);
    expect(input.setInputFiles).not.toHaveBeenCalled();

    await handleFileUpload(input, [small], { maxFileSize: 5 });
    expect(input.setInputFiles).toHaveBeenCalledWith([small]);
  });

  it("does not touch the file system when maxFileSize is omitted", async () => {
    const input = { setInputFiles: vi.fn().mockResolvedValue(undefined) } as unknown as Locator;
    await handleFileUpload(input, [join(dir, "does-not-exist.txt")]);
    expect(input.setInputFiles).toHaveBeenCalledTimes(1);
  });
});

describe("handleDialog", () => {
  it("accepts an action that resolves to a value", async () => {
    const page = { on: vi.fn(), off: vi.fn() } as unknown as Page;
    const result = await handleDialog(page, async () => 123, { timeout: 0 });
    expect(result).toBeNull();
  });
});

describe("testDispatcher forbidRunOnly", () => {
  const tests = [{ name: "a" }, { name: "b", runOnly: true }, { name: "c", skip: true }];

  it("throws a clear error when an entry has runOnly", () => {
    expect(() => testDispatcher(tests, { forbidRunOnly: true })).toThrow(/runOnly.*forbidRunOnly/);
  });

  it("keeps the old behaviour when false or omitted", () => {
    expect(testDispatcher(tests).map((t) => t.name)).toEqual(["b"]);
    expect(testDispatcher(tests, { forbidRunOnly: false }).map((t) => t.name)).toEqual(["b"]);
  });

  it("does not throw when no entry has runOnly", () => {
    expect(testDispatcher([{ name: "a" }, { name: "c", skip: true }], { forbidRunOnly: true })).toEqual([
      { name: "a" },
    ]);
  });
});

describe("extractTableData overloads (runtime unchanged)", () => {
  const rows = [
    ["Name", "Age"],
    ["Ann", "30"],
  ];

  it("array and object formats return the same values as before", async () => {
    expect(await extractTableData(mockTable(rows), { format: "array" })).toEqual([["Ann", "30"]]);
    expect(await extractTableData(mockTable(rows))).toEqual([{ Name: "Ann", Age: "30" }]);
    expect(await extractTableData(mockTable(rows), { format: "array", transformCell: (t) => t.length })).toEqual([
      [3, 2],
    ]);
  });
});

describe("checkAccessibility state options", () => {
  function a11yLocator(states: Record<string, boolean | undefined>) {
    return {
      getAttribute: vi.fn().mockResolvedValue(null),
      evaluate: vi.fn((fn: (el: unknown) => unknown) => {
        if (fn.name === "isFocusable") return Promise.resolve(true);
        if (fn.name === "ariaStates") return Promise.resolve(states);
        return Promise.resolve("x");
      }),
    } as unknown as Locator;
  }

  it("without the options, the result and the browser calls are as before", async () => {
    const locator = a11yLocator({ expanded: true });
    const result = await checkAccessibility(locator);
    expect(result).toEqual({ focusable: true });
    expect(Object.keys(result)).toEqual(["focusable"]);
    expect(locator.evaluate).toHaveBeenCalledTimes(1);

    const legacy = await checkAccessibility(locator, { checkFocusable: false });
    expect(legacy).toEqual({ focusable: true });
  });

  it("adds only the requested state keys that the element has", async () => {
    const locator = a11yLocator({ expanded: false, pressed: undefined, checked: true, selected: true });
    const result = await checkAccessibility(locator, { checkExpanded: true, checkPressed: true, checkChecked: true });
    expect(result).toEqual({ focusable: true, expanded: false, checked: true });
    expect("pressed" in result).toBe(false);
    expect("selected" in result).toBe(false);
  });
});

describe("extractElementData includeComputedStyles", () => {
  it("adds computedStyles only when asked", async () => {
    const locator = {
      textContent: vi.fn().mockResolvedValue("hi"),
      evaluate: vi.fn().mockResolvedValue({ color: "red", display: "block" }),
    } as unknown as Locator;

    expect(await extractElementData(locator)).toEqual({ text: "hi" });
    expect(locator.evaluate).not.toHaveBeenCalled();

    expect(await extractElementData(locator, { includeComputedStyles: true })).toEqual({
      text: "hi",
      computedStyles: { color: "red", display: "block" },
    });
  });
});

describe("dragAndDrop positions", () => {
  function dragMocks() {
    const mouse = {
      down: vi.fn().mockResolvedValue(undefined),
      up: vi.fn().mockResolvedValue(undefined),
      move: vi.fn().mockResolvedValue(undefined),
    };
    const page = { mouse, waitForTimeout: vi.fn().mockResolvedValue(undefined) };
    const make = (box: { x: number; y: number; width: number; height: number }) =>
      ({
        hover: vi.fn().mockResolvedValue(undefined),
        boundingBox: vi.fn().mockResolvedValue(box),
        page: () => page,
      }) as unknown as Locator;
    const source = make({ x: 0, y: 0, width: 100, height: 100 });
    const target = make({ x: 200, y: 0, width: 100, height: 100 });
    return { mouse, source, target };
  }

  it("uses the centers and plain hover() calls by default", async () => {
    const { mouse, source, target } = dragMocks();
    await dragAndDrop(source, target, { steps: 1, delay: 0 });
    expect(source.hover).toHaveBeenCalledWith();
    expect(target.hover).toHaveBeenCalledWith();
    expect(mouse.move).toHaveBeenLastCalledWith(250, 50);
  });

  it("grabs and drops at the given positions", async () => {
    const { mouse, source, target } = dragMocks();
    await dragAndDrop(source, target, {
      steps: 1,
      delay: 0,
      sourcePosition: { x: 10, y: 20 },
      targetPosition: { x: 5, y: 6 },
    });
    expect(source.hover).toHaveBeenCalledWith({ position: { x: 10, y: 20 } });
    expect(target.hover).toHaveBeenCalledWith({ position: { x: 5, y: 6 } });
    expect(mouse.move).toHaveBeenLastCalledWith(205, 6);
  });
});

describe("takeTimestampedScreenshot options", () => {
  it("calls page.screenshot exactly as before without options", async () => {
    const page = { screenshot: vi.fn().mockResolvedValue(undefined) } as unknown as Page;
    const path = await takeTimestampedScreenshot(page, "shot", { path: "out" });
    expect(path).toMatch(/^out\/shot-.*\.png$/);
    expect(page.screenshot).toHaveBeenCalledWith({ path, fullPage: true });
  });

  it("passes the screenshot options and uses the type as extension", async () => {
    const page = { screenshot: vi.fn().mockResolvedValue(undefined) } as unknown as Page;
    const path = await takeTimestampedScreenshot(page, "shot", { type: "jpeg", quality: 70, fullPage: false });
    expect(path).toMatch(/^shot-.*\.jpeg$/);
    expect(page.screenshot).toHaveBeenCalledWith({ path, fullPage: false, type: "jpeg", quality: 70 });
  });

  it("debugScreenshot does not pass its own options to page.screenshot", async () => {
    const element = { evaluateAll: vi.fn().mockResolvedValue(undefined) } as unknown as Locator;
    const page = {
      screenshot: vi.fn().mockResolvedValue(undefined),
      evaluate: vi.fn().mockResolvedValue(undefined),
    } as unknown as Page;
    const path = await debugScreenshot(page, "dbg", { highlightElements: [element], annotations: ["a"] });
    expect(page.screenshot).toHaveBeenCalledWith({ path, fullPage: true });
  });
});

describe("pressKeyCombo with KeyboardComboOptions", () => {
  it("still focuses the element and presses the combo", async () => {
    const keyboard = {
      down: vi.fn().mockResolvedValue(undefined),
      up: vi.fn().mockResolvedValue(undefined),
      press: vi.fn().mockResolvedValue(undefined),
    };
    const page = { keyboard, waitForTimeout: vi.fn().mockResolvedValue(undefined) } as unknown as Page;
    const element = { focus: vi.fn().mockResolvedValue(undefined) } as unknown as Locator;
    await pressKeyCombo(page, "Control+A", { element });
    expect(element.focus).toHaveBeenCalled();
    expect(keyboard.down).toHaveBeenCalledWith("Control");
    expect(keyboard.press).toHaveBeenCalledWith("A");
    expect(keyboard.up).toHaveBeenCalledWith("Control");
  });
});
