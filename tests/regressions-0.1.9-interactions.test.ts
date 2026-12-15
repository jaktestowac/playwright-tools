import { describe, test, expect, vi } from "vitest";
import { handleDialog } from "../src/dialogs";
import { fillForm } from "../src/interactions";
import { pressKeyCombo, dragAndDrop, handleFileUpload } from "../src/advanced-interactions";
import { elementExists, isElementEnabled, waitForVisibleWithRetry, scrollToElement } from "../src/element-queries";

/** A page whose `dialog` listener can be triggered by the test. */
function createDialogPage() {
  let listener: ((dialog: any) => Promise<void>) | undefined;
  const page: any = {
    on: vi.fn((_event: string, fn: any) => (listener = fn)),
    off: vi.fn(() => (listener = undefined)),
  };
  const fire = (dialog: any) => listener?.(dialog);
  return { page, fire };
}

function createDialog(message: string, accept: () => Promise<void> = async () => {}) {
  return {
    type: () => "confirm",
    message: () => message,
    defaultValue: () => "",
    accept: vi.fn(accept),
    dismiss: vi.fn().mockResolvedValue(undefined),
  };
}

describe("0.1.9 regressions: interactions", () => {
  describe("handleDialog", () => {
    test("checks a RegExp expectedMessage without the expect argument", async () => {
      const { page, fire } = createDialogPage();
      const dialog = createDialog("Delete item?");

      await expect(
        handleDialog(page, async () => void fire(dialog), { expectedMessage: /Are you sure/ }),
      ).rejects.toThrow(/does not match/);
      expect(dialog.accept).toHaveBeenCalled();
    });

    test("passes when a RegExp expectedMessage matches, even with /g", async () => {
      const { page, fire } = createDialogPage();
      const pattern = /Delete/g;

      for (let i = 0; i < 2; i++) {
        const info = await handleDialog(page, async () => void fire(createDialog("Delete item?")), {
          expectedMessage: pattern,
        });
        expect(info?.message).toBe("Delete item?");
      }
    });

    test("a string expectedMessage is an exact match", async () => {
      const { page, fire } = createDialogPage();

      await expect(
        handleDialog(page, async () => void fire(createDialog("Delete item?")), { expectedMessage: "Delete item?" }),
      ).resolves.toMatchObject({ message: "Delete item?" });
      await expect(
        handleDialog(page, async () => void fire(createDialog("Delete item?")), { expectedMessage: "Delete" }),
      ).rejects.toThrow(/does not match/);
    });

    test("a string expectedMessage uses toBe when expect is passed", async () => {
      const { page, fire } = createDialogPage();
      const toBe = vi.fn();
      const toMatch = vi.fn();
      const mockExpect = vi.fn(() => ({ toBe, toMatch }));

      await handleDialog(page, async () => void fire(createDialog("Hi")), { expectedMessage: "Hi" }, mockExpect);

      expect(toBe).toHaveBeenCalledWith("Hi");
      expect(toMatch).not.toHaveBeenCalled();
    });

    test("waits for accept() to finish when the dialog appears right before the timeout", async () => {
      const { page, fire } = createDialogPage();
      const dialog = createDialog(
        "Slow",
        () => new Promise((_, reject) => setTimeout(() => reject(new Error("accept failed")), 80)),
      );

      await expect(
        handleDialog(
          page,
          async () => {
            // Opens after the action resolved, 30 ms into a 50 ms timeout; accept() fails at ~110 ms.
            setTimeout(() => void fire(dialog), 30);
          },
          { timeout: 50 },
        ),
      ).rejects.toThrow("accept failed");
    });
  });

  describe("fillForm", () => {
    function trackingLocator(log: string[], name: string) {
      return {
        waitFor: vi.fn(async () => log.push(`${name}:wait`)),
        clear: vi.fn(async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          log.push(`${name}:clear`);
        }),
        fill: vi.fn(async () => log.push(`${name}:fill`)),
      } as any;
    }

    test("fills fields one after another by default", async () => {
      const log: string[] = [];

      await fillForm([
        { locator: trackingLocator(log, "a"), value: "1" },
        { locator: trackingLocator(log, "b"), value: "2" },
      ]);

      expect(log).toEqual(["a:wait", "a:clear", "a:fill", "b:wait", "b:clear", "b:fill"]);
    });

    test("concurrent: true fills in parallel and is not forwarded to fill()", async () => {
      const log: string[] = [];
      const a = trackingLocator(log, "a");
      const b = trackingLocator(log, "b");

      await fillForm(
        [
          { locator: a, value: "1" },
          { locator: b, value: "2" },
        ],
        { concurrent: true, timeout: 1000 },
      );

      expect(log.slice(0, 2)).toEqual(["a:wait", "b:wait"]);
      expect(a.fill).toHaveBeenCalledWith("1", { timeout: 1000 });
    });
  });

  describe("pressKeyCombo", () => {
    function createKeyboardPage() {
      const keyboard = {
        down: vi.fn().mockResolvedValue(undefined),
        up: vi.fn().mockResolvedValue(undefined),
        press: vi.fn().mockResolvedValue(undefined),
      };
      return { keyboard, page: { keyboard, waitForTimeout: vi.fn().mockResolvedValue(undefined) } as any };
    }

    test("releases held modifiers when the main key press throws", async () => {
      const { keyboard, page } = createKeyboardPage();
      keyboard.press.mockRejectedValue(new Error("Unknown key"));

      await expect(pressKeyCombo(page, "Control+Shift+Nope")).rejects.toThrow("Unknown key");

      expect(keyboard.up.mock.calls).toEqual([["Shift"], ["Control"]]);
    });

    test("releases only the modifiers that went down", async () => {
      const { keyboard, page } = createKeyboardPage();
      keyboard.down.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Bad modifier"));

      await expect(pressKeyCombo(page, "Control+Bad+A")).rejects.toThrow("Bad modifier");

      expect(keyboard.press).not.toHaveBeenCalled();
      expect(keyboard.up.mock.calls).toEqual([["Control"]]);
    });

    test("the original error wins over a release error", async () => {
      const { keyboard, page } = createKeyboardPage();
      keyboard.press.mockRejectedValue(new Error("press failed"));
      keyboard.up.mockRejectedValue(new Error("up failed"));

      await expect(pressKeyCombo(page, "Control+A")).rejects.toThrow("press failed");
    });
  });

  describe("dragAndDrop", () => {
    test("reads bounding boxes after hovering the source", async () => {
      const order: string[] = [];
      const mouse = {
        down: vi.fn().mockResolvedValue(undefined),
        up: vi.fn().mockResolvedValue(undefined),
        move: vi.fn().mockResolvedValue(undefined),
      };
      const page = { mouse, waitForTimeout: vi.fn().mockResolvedValue(undefined) };
      const source: any = {
        hover: vi.fn(async () => order.push("source.hover")),
        boundingBox: vi.fn(async () => {
          order.push("source.box");
          return { x: 0, y: 0, width: 10, height: 10 };
        }),
        page: () => page,
      };
      const target: any = {
        hover: vi.fn().mockResolvedValue(undefined),
        boundingBox: vi.fn(async () => {
          order.push("target.box");
          return { x: 100, y: 0, width: 10, height: 10 };
        }),
      };

      await dragAndDrop(source, target, { steps: 2, delay: 0 });

      expect(order).toEqual(["source.hover", "source.box", "target.box"]);
      expect(mouse.move).toHaveBeenLastCalledWith(105, 5);
    });
  });

  describe("handleFileUpload", () => {
    const fileInput = () => ({ setInputFiles: vi.fn().mockResolvedValue(undefined) }) as any;
    const validate = (filePaths: string[], allowedTypes: string[]) =>
      handleFileUpload(fileInput(), filePaths, { validateFileTypes: true, allowedTypes });

    test("accepts upper-case extensions and Windows paths", async () => {
      await expect(validate(["C:\\files\\Report.PDF", "./img/photo.JPG"], [".pdf", ".jpg"])).resolves.toBeUndefined();
    });

    test("accepts allowedTypes written in upper case or without the dot", async () => {
      await expect(validate(["a.pdf", "b.png"], [".PDF", "png"])).resolves.toBeUndefined();
    });

    test("rejects a file without an extension even when a directory has a dot", async () => {
      await expect(validate(["./my.folder/README"], [".folder", ".pdf"])).rejects.toThrow(
        "File type (none) is not allowed",
      );
    });

    test("rejects a dotfile and does not treat its name as an extension", async () => {
      await expect(validate(["/home/me/.pdf"], [".pdf"])).rejects.toThrow("File type (none) is not allowed");
    });

    test("does not validate without validateFileTypes", async () => {
      const input = fileInput();
      await handleFileUpload(input, ["notes.txt"], { allowedTypes: [".pdf"] });
      expect(input.setInputFiles).toHaveBeenCalledWith(["notes.txt"]);
    });
  });

  describe("handleFileUpload waitForUpload", () => {
    function uploadInput(appears: boolean) {
      const hiddenWaits: unknown[] = [];
      const page = {
        locator: vi.fn(() => ({
          first: () => ({
            waitFor: vi.fn((opts: { state: string; timeout: number }) => {
              if (opts.state === "visible") return appears ? Promise.resolve() : Promise.reject(new Error("timeout"));
              hiddenWaits.push(opts);
              return Promise.reject(new Error("still visible"));
            }),
          }),
        })),
        waitForTimeout: vi.fn().mockResolvedValue(undefined),
      };
      return {
        input: { setInputFiles: vi.fn().mockResolvedValue(undefined), page: () => page } as any,
        page,
        hiddenWaits,
      };
    }

    test("waits for indicators to disappear once one appeared, without throwing on timeout", async () => {
      const { input, hiddenWaits } = uploadInput(true);

      await expect(
        handleFileUpload(input, ["a.pdf"], { waitForUpload: true, uploadTimeout: 1234 }),
      ).resolves.toBeUndefined();

      expect(hiddenWaits).toHaveLength(5);
      expect(hiddenWaits[0]).toEqual({ state: "hidden", timeout: 1234 });
    });

    test("returns when no indicator appears, without a fixed extra wait", async () => {
      const { input, page, hiddenWaits } = uploadInput(false);

      await expect(handleFileUpload(input, ["a.pdf"], { waitForUpload: true })).resolves.toBeUndefined();

      expect(hiddenWaits).toHaveLength(0);
      expect(page.waitForTimeout).not.toHaveBeenCalled();
    });
  });

  describe("elementExists / isElementEnabled", () => {
    function multiMatchLocator() {
      const first = {
        waitFor: vi.fn().mockResolvedValue(undefined),
        isVisible: vi.fn().mockResolvedValue(true),
        isEnabled: vi.fn().mockResolvedValue(true),
      };
      const strictError = () => Promise.reject(new Error("strict mode violation: resolved to 2 elements"));
      const locator: any = {
        first: vi.fn(() => first),
        count: vi.fn().mockResolvedValue(2),
        waitFor: vi.fn(strictError),
        isVisible: vi.fn(strictError),
        isEnabled: vi.fn(strictError),
      };
      return { locator, first };
    }

    test("elementExists is true for a locator matching several elements", async () => {
      const { locator, first } = multiMatchLocator();

      expect(await elementExists(locator)).toBe(true);
      expect(await elementExists(locator, { timeout: 0 })).toBe(true);
      expect(first.waitFor).toHaveBeenCalledWith({ state: "attached", timeout: 5000 });
    });

    test("isElementEnabled checks the first match instead of returning false", async () => {
      const { locator, first } = multiMatchLocator();

      expect(await isElementEnabled(locator)).toBe(true);
      expect(await isElementEnabled(locator, { timeout: 0 })).toBe(true);

      first.isEnabled.mockResolvedValue(false);
      expect(await isElementEnabled(locator)).toBe(false);
    });
  });

  describe("waitForVisibleWithRetry", () => {
    test("timeout: 0 checks once, immediately", async () => {
      const locator: any = { isVisible: vi.fn().mockResolvedValue(false), waitFor: vi.fn() };

      await expect(waitForVisibleWithRetry(locator, { timeout: 0 })).rejects.toThrow(/not visible/);
      expect(locator.waitFor).not.toHaveBeenCalled();

      locator.isVisible.mockResolvedValue(true);
      await expect(waitForVisibleWithRetry(locator, { timeout: 0 })).resolves.toBeUndefined();
    });

    test("a small timeout is honoured and backoff pauses stay within it", async () => {
      const timeouts: number[] = [];
      const locator: any = {
        waitFor: vi.fn(async ({ timeout }: { timeout: number }) => {
          timeouts.push(timeout);
          await new Promise((resolve) => setTimeout(resolve, timeout));
          throw new Error("not visible");
        }),
      };
      const started = Date.now();

      await expect(waitForVisibleWithRetry(locator, { timeout: 300, retries: 3 })).rejects.toThrow("not visible");

      const elapsed = Date.now() - started;
      expect(elapsed).toBeLessThan(600);
      expect(timeouts[0]).toBeLessThanOrEqual(75);
      expect(timeouts.every((t) => t > 0)).toBe(true);
    });
  });

  describe("scrollToElement", () => {
    test("applies the offset after the in-page scroll (which waits for smooth scrolling) finished", async () => {
      const order: string[] = [];
      const page = {
        evaluate: vi.fn(async () => order.push("offset")),
        waitForTimeout: vi.fn().mockResolvedValue(undefined),
      };
      const locator: any = {
        scrollIntoViewIfNeeded: vi.fn().mockResolvedValue(undefined),
        evaluate: vi.fn(async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
          order.push("scrollIntoView settled");
        }),
        page: () => page,
      };

      await scrollToElement(locator, { offset: { y: -50 } });

      expect(order).toEqual(["scrollIntoView settled", "offset"]);
      expect(locator.evaluate).toHaveBeenCalledWith(expect.any(Function), {
        behavior: "smooth",
        block: "start",
        inline: "nearest",
      });
      expect(page.evaluate).toHaveBeenCalledWith(expect.any(Function), [0, -50]);
    });
  });
});
