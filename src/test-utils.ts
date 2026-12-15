import type { TestConfig, TestDispatcherOptions } from "./types";

/**
 * Filter and dispatch tests based on skip and runOnly flags.
 * Implements test selection logic similar to Jest's test.only() and test.skip().
 *
 * Rules:
 * - If any test has `runOnly: true`, only those tests will be returned (their `skip` flag is not checked)
 * - Otherwise, all tests except those with `skip: true` will be returned
 * - With `forbidRunOnly: true`, any `runOnly: true` entry makes the call throw instead
 * * @template T - Test object type that extends the base test interface
 * @param tests - Array of test objects with optional skip and runOnly properties
 * @param options - Configuration options for test filtering
 * @param options.shouldThrow - Whether to throw errors on invalid input (default: false)
 * @param options.customFilter - Optional function to apply additional filtering to selected tests
 * @param options.forbidRunOnly - Throw when any test has `runOnly: true`, like Playwright's `forbidOnly`
 *   (default: false). Use `forbidRunOnly: !!process.env.CI` so a leftover `runOnly` fails CI.
 * @returns Filtered array of tests that should be executed
 * * @example
 * ```typescript
 * const tests = [
 *   { name: 'test1', testData: 'some data', skip: false },
 *   { name: 'test2', testData: 'other data', skip: true },
 *   { name: 'test3', testData: 'more data', runOnly: true },
 *   { name: 'test4', testData: 'additional data' }
 * ];
 *
 * const toRun = testDispatcher(tests);
 * // Returns: [{ name: 'test3', runOnly: true }] because runOnly takes precedence
 *
 * // Using customFilter to filter by test name pattern
 * const filteredTests = testDispatcher(tests, {
 *   customFilter: (test) => test.name.includes('test1')
 * });
 *
 * // then:
 * toRun.forEach(test => {
 *   test(name, async ({ page }) => {
 *     const { testData } = test;
 *     // Use testData in the test implementation
 *     await page.goto('/');
 *   });
 * });
 * ```
 */
export function testDispatcher<T extends { skip?: boolean; runOnly?: boolean } = TestConfig>(
  tests: T[],
  options: TestDispatcherOptions<T> = {},
): T[] {
  const { shouldThrow = false, customFilter, forbidRunOnly = false } = options;

  if (tests === undefined || tests === null) {
    if (shouldThrow) {
      throw new Error("Expected an array of tests, but received null or undefined");
    }
    return [];
  }

  if (!Array.isArray(tests)) {
    if (shouldThrow) {
      throw new Error("Expected an array of tests.");
    }
    return [];
  }

  if (tests.length === 0) return [];

  const runOnlyTests = tests.filter((test) => test?.runOnly);
  if (runOnlyTests.length > 0) {
    if (forbidRunOnly) {
      throw new Error(
        `testDispatcher: ${runOnlyTests.length} test(s) have runOnly: true, but forbidRunOnly is set. ` +
          `Remove runOnly before committing (forbidRunOnly works like Playwright's forbidOnly).`,
      );
    }
    return customFilter ? runOnlyTests.filter(customFilter) : runOnlyTests;
  }

  const filteredTests = tests.filter((test) => !test?.skip);
  return customFilter ? filteredTests.filter(customFilter) : filteredTests;
}
