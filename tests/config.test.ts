import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_TIMEOUT, configureTools, getDefaultTimeout, getToolsConfig, resetToolsConfig } from "../src/config";

describe("configureTools", () => {
  afterEach(() => resetToolsConfig());

  it("defaults to 30000 ms", () => {
    expect(DEFAULT_TIMEOUT).toBe(30000);
    expect(getDefaultTimeout()).toBe(30000);
  });

  it("changes the default timeout and returns the config in effect", () => {
    expect(configureTools({ defaultTimeout: 5000 })).toEqual({ defaultTimeout: 5000 });
    expect(getDefaultTimeout()).toBe(5000);
  });

  it("accepts 0 and ignores undefined keys", () => {
    configureTools({ defaultTimeout: 0 });
    expect(getDefaultTimeout()).toBe(0);
    configureTools({ defaultTimeout: undefined });
    expect(getDefaultTimeout()).toBe(0);
  });

  it("rejects negative, NaN and infinite timeouts without changing the config", () => {
    for (const bad of [-1, NaN, Infinity]) {
      expect(() => configureTools({ defaultTimeout: bad })).toThrow(/defaultTimeout/);
    }
    expect(getDefaultTimeout()).toBe(30000);
  });

  it("returns copies, so callers cannot mutate the config", () => {
    const snapshot = getToolsConfig();
    snapshot.defaultTimeout = 1;
    expect(getDefaultTimeout()).toBe(30000);
  });

  it("shares state across separate copies of the module (separately bundled entries)", () => {
    const key = Symbol.for("playwright-tools.config");
    configureTools({ defaultTimeout: 1234 });
    expect((globalThis as Record<symbol, unknown>)[key]).toEqual({ defaultTimeout: 1234 });
  });

  it("resetToolsConfig restores the defaults", () => {
    configureTools({ defaultTimeout: 1 });
    resetToolsConfig();
    expect(getDefaultTimeout()).toBe(30000);
  });
});
