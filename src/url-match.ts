/**
 * Internal URL matching shared by the navigation and network helpers.
 * Not part of the public entry points: each module that imports it gets its own bundled copy.
 */

/**
 * How a string URL pattern is compared with a URL. A `RegExp` pattern is always tested as a regex.
 *
 * - `"substring"`: the URL contains the string.
 * - `"regex"`: the string is compiled with `new RegExp(pattern)` and tested against the URL.
 *   An invalid regex throws when the matcher is created.
 * - `"glob"`: the `page.waitForURL` rules. `*` matches any characters except `/`, `**` matches any
 *   characters. A relative pattern (`/api/users`) is resolved against the origin of the URL being
 *   checked. An absolute pattern without `*` must equal the URL.
 */
export type UrlMatchMode = "substring" | "regex" | "glob";

/** Test a RegExp without being affected by (or changing) the `lastIndex` of a `g`/`y` regex. */
export function testRegExp(pattern: RegExp, value: string): boolean {
  if (!pattern.global && !pattern.sticky) return pattern.test(value);
  return new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, "")).test(value);
}

const GLOB_CHARS = /\*/;
const ABSOLUTE_URL = /^[a-zA-Z][a-zA-Z\d+.-]*:/;

/** Convert a URL glob to a RegExp: `**` matches any characters, `*` any characters except `/`. */
export function globToRegExp(glob: string): RegExp {
  let source = "^";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        while (glob[i + 1] === "*") i++;
        source += ".*";
      } else {
        source += "[^/]*";
      }
    } else {
      source += c.replace(/[.+?^${}()|[\]\\/]/g, "\\$&");
    }
  }
  return new RegExp(source + "$");
}

/** Resolve a relative URL (or URL glob) against the origin of `currentUrl`, as `page.waitForURL` does with a base URL. */
export function resolveAgainstOrigin(expected: string, currentUrl: string): string {
  if (ABSOLUTE_URL.test(expected) || expected.startsWith("*")) return expected;
  let origin: string;
  try {
    origin = new URL(currentUrl).origin;
  } catch {
    return expected;
  }
  // about:blank, data: and file: URLs have an opaque ("null") origin, so there is nothing to resolve against.
  if (!origin || origin === "null") return expected;
  if (GLOB_CHARS.test(expected)) {
    // Do not pass globs through `new URL()`, which would percent-encode `*`.
    return origin + (expected.startsWith("/") ? "" : "/") + expected;
  }
  try {
    return new URL(expected, origin).toString();
  } catch {
    return expected;
  }
}

/**
 * Check a URL against a string or RegExp the way `page.waitForURL` treats them:
 * strings may be relative (resolved against the URL's own origin) and may use `*` / `**` globs.
 * An absolute string without glob characters must match exactly.
 */
export function urlMatchesExpected(current: string, expected: string | RegExp): boolean {
  if (typeof expected !== "string") return testRegExp(expected, current);
  if (current === expected) return true;
  const resolved = resolveAgainstOrigin(expected, current);
  if (GLOB_CHARS.test(resolved)) return globToRegExp(resolved).test(current);
  return current === resolved;
}

/**
 * Build a predicate for `pattern`, compiling it once. A `RegExp` ignores `mode`.
 * @throws SyntaxError when `mode` is `"regex"` and the string is not a valid regular expression.
 */
export function createUrlMatcher(pattern: string | RegExp, mode: UrlMatchMode): (url: string) => boolean {
  if (pattern instanceof RegExp) {
    const regex = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ""));
    return (url) => regex.test(url);
  }
  switch (mode) {
    case "substring":
      return (url) => url.includes(pattern);
    case "regex": {
      const regex = new RegExp(pattern);
      return (url) => regex.test(url);
    }
    case "glob":
      return (url) => urlMatchesExpected(url, pattern);
    default:
      throw new Error(`Unknown URL match mode ${JSON.stringify(mode)}; use "substring", "regex" or "glob".`);
  }
}

/** One-off form of {@link createUrlMatcher}. */
export function matchUrl(url: string, pattern: string | RegExp, mode: UrlMatchMode): boolean {
  return createUrlMatcher(pattern, mode)(url);
}
