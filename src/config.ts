/**
 * Library-wide settings for playwright-tools.
 *
 * Everything here is opt-in: without a call to {@link configureTools}, every helper keeps
 * its documented default (30 000 ms for timeouts).
 */

/** The timeout helpers use when the caller passes none. */
export const DEFAULT_TIMEOUT = 30000;

export interface ToolsConfig {
  /**
   * Default timeout in milliseconds for helpers that wait, used when a call passes no `timeout`.
   * Default: 30000. An explicit `timeout` on a call always wins.
   */
  defaultTimeout: number;
}

const defaults: ToolsConfig = {
  defaultTimeout: DEFAULT_TIMEOUT,
};

// Each subpath entry (and the CJS and ESM builds) is bundled separately, so every bundle
// gets its own copy of this module. Keeping the state on globalThis under a registered
// symbol makes all copies share one configuration.
const STATE_KEY = Symbol.for("playwright-tools.config");

type GlobalWithState = typeof globalThis & { [STATE_KEY]?: ToolsConfig };

function state(): ToolsConfig {
  const g = globalThis as GlobalWithState;
  if (!g[STATE_KEY]) g[STATE_KEY] = { ...defaults };
  return g[STATE_KEY] as ToolsConfig;
}

function setState(next: ToolsConfig): void {
  (globalThis as GlobalWithState)[STATE_KEY] = next;
}

/**
 * Change library-wide defaults. Call it once, e.g. in a global setup file or at the top of a spec.
 * Only the keys you pass change; the rest keep their values.
 *
 * The setting is per worker process: Playwright runs each worker in its own process, so call it
 * where every worker loads it (a fixture file or the spec itself), not only in `globalSetup`.
 *
 * @returns The configuration now in effect.
 *
 * @example
 * ```typescript
 * import { configureTools } from "playwright-tools";
 *
 * configureTools({ defaultTimeout: 10_000 });
 * ```
 */
export function configureTools(config: Partial<ToolsConfig>): ToolsConfig {
  if (config.defaultTimeout !== undefined) {
    const value = config.defaultTimeout;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      throw new Error(`configureTools: defaultTimeout must be a finite number >= 0, got ${String(value)}`);
    }
  }
  setState({ ...state(), ...stripUndefined(config) });
  return getToolsConfig();
}

/** Returns a copy of the configuration now in effect. */
export function getToolsConfig(): ToolsConfig {
  return { ...state() };
}

/** Restores every setting to its built-in default. Useful in test teardown. */
export function resetToolsConfig(): void {
  setState({ ...defaults });
}

/**
 * The default timeout helpers should use when the caller passed none.
 * @internal Used by the helpers; exported so custom helpers can follow the same setting.
 */
export function getDefaultTimeout(): number {
  return state().defaultTimeout;
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  const result: Partial<T> = {};
  for (const key of Object.keys(value) as (keyof T)[]) {
    if (value[key] !== undefined) result[key] = value[key];
  }
  return result;
}
