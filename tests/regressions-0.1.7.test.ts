import { describe, test, expect, vi } from "vitest";
import { PerformanceAlertMonitor } from "../src/performance";
import { retryAction } from "../src/retry";

describe("0.1.7 regressions", () => {
  describe("PerformanceAlertMonitor", () => {
    test("raises an error alert when a measured operation throws", async () => {
      const monitor = new PerformanceAlertMonitor();

      await expect(
        monitor.measure(async () => {
          throw new Error("boom");
        }, "failing-op"),
      ).rejects.toThrow("boom");

      expect(monitor.getAlerts()).toEqual([expect.objectContaining({ operation: "failing-op", type: "error" })]);
    });

    test("raises a slow alert when an operation exceeds the threshold", () => {
      const monitor = new PerformanceAlertMonitor();
      const now = vi.spyOn(performance, "now").mockReturnValueOnce(0).mockReturnValueOnce(1500);

      monitor.measureSync(() => 1, "slow-op");
      now.mockRestore();

      expect(monitor.getAlerts()).toEqual([expect.objectContaining({ operation: "slow-op", type: "slow" })]);
    });
  });

  describe("retryAction", () => {
    test("maxRetries: 0 makes exactly one attempt", async () => {
      const action = vi.fn().mockRejectedValue(new Error("fail"));

      await expect(retryAction(action, { maxRetries: 0 })).rejects.toThrow("fail");

      expect(action).toHaveBeenCalledTimes(1);
    });

    test("baseDelay: 0 retries without waiting", async () => {
      const action = vi.fn().mockRejectedValueOnce(new Error("fail")).mockResolvedValue("ok");
      const started = Date.now();

      await expect(retryAction(action, { maxRetries: 1, baseDelay: 0 })).resolves.toBe("ok");

      expect(Date.now() - started).toBeLessThan(200);
    });
  });
});
