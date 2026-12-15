import type { Page, Request, Response } from "@playwright/test";
import {
  NetworkRequestData,
  NetworkResponseData,
  NetworkEvent,
  NetworkMonitoringOptions,
  NetworkMonitoringReport,
} from "./types";
import { createUrlMatcher } from "./url-match";

/**
 * Advanced Network Monitoring utility for comprehensive network analysis.
 * Monitors all network requests and responses between specified moments.
 *
 * @example
 * ```typescript
 * const monitor = createNetworkMonitor(page, {
 *   captureResponseBodies: true,
 *   urlFilter: '**\/api/**',
 *   match: 'glob',
 *   slowRequestThreshold: 1000
 * });
 *
 * await monitor.start();
 * // Perform actions that generate network traffic
 * await page.goto('/api-heavy-page');
 * await monitor.stop();
 *
 * const report = monitor.getReport();
 * console.log(`Monitored ${report.summary.totalRequests} requests`);
 * ```
 */
export function createNetworkMonitor(page: Page, options: NetworkMonitoringOptions = {}) {
  if (!page) {
    throw new Error("Page instance is required for network monitoring");
  }

  const events: NetworkEvent[] = [];
  // Requests still in flight. Entries are removed once the response or failure is recorded,
  // so the map does not grow for the life of the monitor or keep Request objects alive.
  const requestMap = new Map<Request, NetworkRequestData>();
  // Requests that already got their response. A `requestfailed` can still follow (the body
  // failed to load); this lets it pair with its request without keeping the Request alive.
  let finishedRequests = new WeakMap<Request, NetworkRequestData>();
  // Size in bytes of each response, when known (content-length header or captured body).
  const responseSizes = new WeakMap<NetworkResponseData, number>();
  let isMonitoring = false;
  let startTime: number;
  let endTime: number | undefined;
  const defaultOptions = {
    captureRequestBodies: false,
    captureResponseBodies: false,
    maxBodySize: 1024 * 1024, // 1MB
    urlFilter: /.*/,
    methodFilter: [],
    resourceTypeFilter: [],
    trackPerformance: true,
    analyzeSlowRequests: true,
    slowRequestThreshold: 1000,
    maxEvents: 10000,
    onError: () => {}, // Default no-op error handler
    // Skip explicit `undefined` values so they do not overwrite the defaults
    // (e.g. `{ methodFilter: undefined }` would crash inside the event handlers).
    ...(Object.fromEntries(
      Object.entries(options).filter(([, value]) => value !== undefined),
    ) as NetworkMonitoringOptions),
  };
  let requestCounter = 0;
  // With an explicit `match`, a string urlFilter is compiled once (an invalid regex throws here).
  // Without it, the legacy substring check below is used.
  const urlFilterMatcher =
    typeof defaultOptions.urlFilter === "string" && defaultOptions.match
      ? createUrlMatcher(defaultOptions.urlFilter, defaultOptions.match)
      : undefined;

  // Event handlers still running (they await headers/bodies); stop() waits for them.
  const pending = new Set<Promise<void>>();
  function tracked<T>(handler: (arg: T) => Promise<void>) {
    return (arg: T): Promise<void> => {
      const promise = handler(arg).catch((error) => handleError(error as Error, "Network event handler failed"));
      pending.add(promise);
      void promise.finally(() => pending.delete(promise));
      return promise;
    };
  }

  function generateRequestId(): string {
    return `req_${Date.now()}_${++requestCounter}`;
  }

  function addEvent(event: NetworkEvent): void {
    events.push(event);
    // Prevent memory leaks by limiting the number of stored events
    if (events.length > defaultOptions.maxEvents) {
      events.shift(); // Remove oldest event
    }
  }

  function handleError(error: Error, context: string): void {
    try {
      defaultOptions.onError(error, context);
    } catch (e) {
      // Prevent error handler from breaking the monitoring
      console.warn(`Network monitor error handler failed: ${e}`);
    }
  }

  function shouldCaptureRequest(request: Request): boolean {
    const url = request.url();
    const method = request.method();
    const resourceType = request.resourceType();

    // URL filter
    const urlPattern = defaultOptions.urlFilter;
    if (urlFilterMatcher) {
      if (!urlFilterMatcher(url)) return false;
    } else if (typeof urlPattern === "string" && !url.includes(urlPattern)) {
      return false;
    }
    if (urlPattern instanceof RegExp) {
      urlPattern.lastIndex = 0; // a /g or /y pattern would otherwise skip every other match
      if (!urlPattern.test(url)) return false;
    }

    // Method filter (case-insensitive: ["get"] matches GET requests)
    if (
      defaultOptions.methodFilter.length > 0 &&
      !defaultOptions.methodFilter.some((m) => String(m).toUpperCase() === method.toUpperCase())
    ) {
      return false;
    }

    // Resource type filter
    if (defaultOptions.resourceTypeFilter.length > 0 && !defaultOptions.resourceTypeFilter.includes(resourceType)) {
      return false;
    }

    return true;
  }
  async function onRequest(request: Request) {
    if (!isMonitoring || !shouldCaptureRequest(request)) return;

    const id = generateRequestId();
    const timestamp = Date.now();
    let postData: string | undefined;
    if (defaultOptions.captureRequestBodies) {
      try {
        const body = request.postData();
        if (body && body.length <= defaultOptions.maxBodySize) {
          postData = body;
        }
      } catch (error) {
        handleError(error as Error, "Failed to capture request body");
      }
    }

    const requestData: NetworkRequestData = {
      id,
      timestamp,
      url: request.url(),
      method: request.method(),
      headers: {},
      postData,
      resourceType: request.resourceType(),
      timing: {
        startTime: timestamp,
      },
    };

    // Register the request before any await: a fast response event can otherwise run
    // first, find no entry in requestMap and lose its pairing and duration.
    requestMap.set(request, requestData);

    const event: NetworkEvent = {
      id,
      type: "request",
      timestamp,
      request: requestData,
    };

    addEvent(event);

    try {
      requestData.headers = await request.allHeaders();
    } catch (error) {
      handleError(error as Error, "Failed to get request headers");
    }
  }
  async function onResponse(response: Response) {
    if (!isMonitoring) return;

    const request = response.request();
    if (!shouldCaptureRequest(request)) return;

    const timestamp = Date.now();
    // Looked up before any await: the request handler registers the request synchronously,
    // so the pair is found even when the response event fires right after the request.
    const requestData = requestMap.get(request) ?? finishedRequests.get(request);

    if (requestData) {
      requestData.timing.endTime = timestamp;
      requestData.timing.duration = timestamp - requestData.timing.startTime;
      requestMap.delete(request);
      finishedRequests.set(request, requestData);
    }

    let headers: Record<string, string> = {};
    try {
      headers = await response.allHeaders();
    } catch (error) {
      handleError(error as Error, "Failed to get response headers");
    }
    // Header names from allHeaders() are lower-case; look up case-insensitively anyway
    const header = (name: string) => Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1];

    // Prefer the content-length header: it is known without reading the body.
    let size: number | undefined;
    const contentLength = header("content-length");
    if (contentLength !== undefined && /^\s*\d+\s*$/.test(contentLength)) {
      size = Number(contentLength);
    }

    let body: string | undefined;
    if (defaultOptions.captureResponseBodies) {
      try {
        const responseBody = await response.body();
        size ??= responseBody.length; // Buffer length: bytes, not characters
        if (responseBody.length <= defaultOptions.maxBodySize) {
          // Check if content is text-based to avoid corrupting binary data
          const contentType = header("content-type") || "";

          const isTextContent =
            contentType.includes("text/") ||
            contentType.includes("application/json") ||
            contentType.includes("application/xml") ||
            contentType.includes("application/javascript") ||
            contentType.includes("application/css");

          if (isTextContent) {
            body = responseBody.toString();
          } else {
            body = `[Binary data: ${responseBody.length} bytes, type: ${contentType}]`;
          }
        }
      } catch (error) {
        handleError(error as Error, "Failed to capture response body");
      }
    }

    const responseData: NetworkResponseData = {
      id: requestData?.id || generateRequestId(),
      timestamp,
      url: response.url(),
      status: response.status(),
      statusText: response.statusText(),
      headers,
      body,
      timing: {
        responseTime: timestamp,
        duration: requestData?.timing.duration || 0,
      },
    };
    if (size !== undefined) {
      responseData.size = size;
      responseSizes.set(responseData, size);
    }

    const event: NetworkEvent = {
      id: responseData.id,
      type: "response",
      timestamp,
      request: requestData,
      response: responseData,
    };

    addEvent(event);
  }
  async function onRequestFailed(request: Request) {
    if (!isMonitoring || !shouldCaptureRequest(request)) return;

    const timestamp = Date.now();
    const requestData = requestMap.get(request) ?? finishedRequests.get(request);

    if (requestData) {
      requestData.timing.endTime = timestamp;
      requestData.timing.duration = timestamp - requestData.timing.startTime;
    }
    requestMap.delete(request);
    finishedRequests.delete(request);

    const event: NetworkEvent = {
      id: requestData?.id || generateRequestId(),
      type: "requestfailed",
      timestamp,
      request: requestData,
      error: `Request failed: ${request.failure()?.errorText}`,
    };

    addEvent(event);
  }

  const handleRequest = tracked(onRequest);
  const handleResponse = tracked(onResponse);
  const handleRequestFailed = tracked(onRequestFailed);

  // Methods call each other through `monitor`, not `this`, so they also work when destructured
  // (`const { exportToJson } = monitor`).
  const monitor = {
    /**
     * Start monitoring network activity.
     * @returns Promise that resolves when monitoring is active
     */
    async start(): Promise<void> {
      if (isMonitoring) {
        throw new Error("Network monitoring is already active");
      }

      events.length = 0;
      requestMap.clear();
      finishedRequests = new WeakMap();
      requestCounter = 0;
      isMonitoring = true;
      startTime = Date.now();
      endTime = undefined; // otherwise a restarted monitor reports a negative duration

      page.on("request", handleRequest);
      page.on("response", handleResponse);
      page.on("requestfailed", handleRequestFailed);
    },

    /**
     * Stop monitoring network activity.
     * @returns Promise that resolves when monitoring is stopped
     */
    async stop(): Promise<void> {
      if (!isMonitoring) {
        throw new Error("Network monitoring is not active");
      }

      isMonitoring = false;
      endTime = Date.now();

      page.off("request", handleRequest);
      page.off("response", handleResponse);
      page.off("requestfailed", handleRequestFailed);

      // Let handlers that were already running (awaiting headers/bodies) record their events,
      // so a report taken right after stop() is complete.
      await Promise.allSettled([...pending]);
    },

    /**
     * Check if monitoring is currently active.
     */
    isActive(): boolean {
      return isMonitoring;
    },

    /**
     * Get all captured network events.
     */
    getEvents(): NetworkEvent[] {
      return [...events];
    },

    /**
     * Get events filtered by type.
     */
    getEventsByType(type: "request" | "response" | "requestfailed"): NetworkEvent[] {
      return events.filter((event) => event.type === type);
    },

    /**
     * Get events for a specific URL pattern.
     *
     * @param urlPattern - A RegExp, or a string matched per `match`
     * @param match - How a string is matched: `"substring"` (the default when omitted), `"regex"` or
     *   `"glob"` (`page.waitForURL` rules). Ignored for a RegExp.
     */
    getEventsByUrl(urlPattern: string | RegExp, match?: "substring" | "regex" | "glob"): NetworkEvent[] {
      // createUrlMatcher drops g/y: a stateful pattern would carry lastIndex between URLs and skip every other match
      const matches = createUrlMatcher(urlPattern, match ?? "substring");
      return events.filter((event) => matches(event.request?.url || event.response?.url || ""));
    },

    /**
     * Clear all captured events.
     */
    clear(): void {
      events.length = 0;
      requestMap.clear();
      finishedRequests = new WeakMap();
      requestCounter = 0;
    },

    /**
     * Generate a comprehensive monitoring report.
     * `report.events` and `report.requests` are the same array of every captured event.
     */
    getReport(): NetworkMonitoringReport & { events: NetworkEvent[] } {
      const responses = events.filter((e) => e.type === "response");
      const failedRequests = events.filter((e) => e.type === "requestfailed");
      const requests = events.filter((e) => e.type === "request");

      // Calculate response times
      const responseTimes = responses.map((e) => e.response?.timing.duration || 0).filter((duration) => duration > 0);

      const averageResponseTime =
        responseTimes.length > 0 ? responseTimes.reduce((sum, time) => sum + time, 0) / responseTimes.length : 0; // Find slowest and fastest requests
      const slowestRequest =
        responses.length > 0
          ? responses.reduce(
              (slowest, current) => {
                const currentDuration = current.response?.timing.duration || 0;
                const slowestDuration = slowest?.response?.timing.duration || 0;
                return currentDuration > slowestDuration ? current : slowest;
              },
              null as NetworkEvent | null,
            )
          : null;

      const fastestRequest =
        responses.length > 0
          ? responses.reduce(
              (fastest, current) => {
                const currentDuration = current.response?.timing.duration || 0;
                const fastestDuration = fastest?.response?.timing.duration || Infinity;
                return currentDuration < fastestDuration ? current : fastest;
              },
              null as NetworkEvent | null,
            )
          : null;

      // Calculate data transferred, in bytes. Responses of unknown size (no content-length
      // header and body not captured) count as 0 here and are left out of the average.
      const sizeOf = (event: NetworkEvent) => (event.response ? responseSizes.get(event.response) : undefined);
      const totalDataTransferred = responses.reduce((total, event) => total + (sizeOf(event) ?? 0), 0);

      // Identify slow requests (skipped with analyzeSlowRequests: false)
      const slowRequests =
        defaultOptions.analyzeSlowRequests === false
          ? []
          : responses.filter((event) => (event.response?.timing.duration || 0) > defaultOptions.slowRequestThreshold);

      // URL analysis
      const urlCounts = new Map<string, number>();
      const urlSizes = new Map<string, number[]>();
      const urlTimes = new Map<string, number[]>();

      responses.forEach((event) => {
        const url = event.response?.url || "";
        const size = sizeOf(event) ?? 0;
        const time = event.response?.timing.duration || 0;

        urlCounts.set(url, (urlCounts.get(url) || 0) + 1);

        if (!urlSizes.has(url)) urlSizes.set(url, []);
        urlSizes.get(url)!.push(size);

        if (!urlTimes.has(url)) urlTimes.set(url, []);
        urlTimes.get(url)!.push(time);
      });

      const mostFrequentUrls = Array.from(urlCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([url, count]) => ({ url, count }));
      const largestResponses = Array.from(urlSizes.entries())
        .map(([url, sizes]) => ({
          url,
          size: sizes.length > 0 ? Math.max(...sizes) : 0,
        }))
        .sort((a, b) => b.size - a.size)
        .slice(0, 10);

      const slowestEndpoints = Array.from(urlTimes.entries())
        .map(([url, times]) => ({
          url,
          averageTime: times.length > 0 ? times.reduce((sum, time) => sum + time, 0) / times.length : 0,
        }))
        .sort((a, b) => b.averageTime - a.averageTime)
        .slice(0, 10);

      // Performance metrics
      const monitoringDuration = endTime ? endTime - startTime : Date.now() - startTime;
      const requestsPerSecond = monitoringDuration > 0 ? (requests.length / monitoringDuration) * 1000 : 0;

      const requestSizes = requests.map((e) => e.request?.postData?.length || 0).filter((size) => size > 0);
      const averageRequestSize =
        requestSizes.length > 0 ? requestSizes.reduce((sum, size) => sum + size, 0) / requestSizes.length : 0;

      const knownResponseSizes = responses.map(sizeOf).filter((size): size is number => size !== undefined);
      const averageResponseSize =
        knownResponseSizes.length > 0
          ? knownResponseSizes.reduce((sum, size) => sum + size, 0) / knownResponseSizes.length
          : 0;

      const allEvents = [...events];
      const report: NetworkMonitoringReport = {
        summary: {
          totalRequests: requests.length,
          totalResponses: responses.length,
          failedRequests: failedRequests.length,
          averageResponseTime,
          slowestRequest: slowestRequest || undefined,
          fastestRequest: fastestRequest || undefined,
          totalDataTransferred,
          monitoringDuration,
        },
        requests: allEvents,
        slowRequests,
        failedRequests,
        performanceMetrics: {
          requestsPerSecond,
          averageRequestSize,
          averageResponseSize,
        },
        urlAnalysis: {
          mostFrequentUrls,
          largestResponses,
          slowestEndpoints,
        },
      };
      // Non-enumerable alias: JSON output, object spreads and deep-equality checks stay as before.
      Object.defineProperty(report, "events", {
        value: allEvents,
        enumerable: false,
        writable: true,
        configurable: true,
      });
      return report as NetworkMonitoringReport & { events: NetworkEvent[] };
    },

    /**
     * Export monitoring data to JSON format.
     */
    exportToJson(): string {
      return JSON.stringify(monitor.getReport(), null, 2);
    },

    /**
     * Export monitoring data to CSV format.
     */
    exportToCsv(): string {
      const csvRows: string[] = [];
      const headers = [
        "Timestamp",
        "Type",
        "Method",
        "URL",
        "Status",
        "Duration (ms)",
        "Request Size",
        "Response Size",
        "Error",
      ];
      csvRows.push(headers.join(","));

      events.forEach((event) => {
        const row = [
          new Date(event.timestamp).toISOString(),
          event.type,
          event.request?.method || "",
          event.request?.url || event.response?.url || "",
          event.response?.status || "",
          event.response?.timing.duration || event.request?.timing.duration || "",
          event.request?.postData?.length || "",
          (event.response && responseSizes.get(event.response)) ?? "",
          event.error || "",
        ];
        // RFC 4180: quote every field and double any quote inside it
        csvRows.push(row.map((field) => `"${String(field).replace(/"/g, '""')}"`).join(","));
      });

      return csvRows.join("\n");
    },
  };
  return monitor;
}

/**
 * Monitor network activity during execution of an operation.
 * Convenience function that starts monitoring, executes operation, stops monitoring, and returns results.
 *
 * @param page - The Playwright page instance
 * @param operation - The operation to monitor
 * @param options - Monitoring options
 * @returns Promise that resolves to the operation result and monitoring report
 *
 * @example
 * ```typescript
 * const { result, report } = await monitorNetworkDuring(
 *   page,
 *   async () => {
 *     await page.goto('/api-page');
 *     await page.click('#load-data');
 *     return await page.textContent('#result');
 *   },
 *   { captureResponseBodies: true }
 * );
 *
 * console.log(`Operation result: ${result}`);
 * console.log(`Total requests: ${report.summary.totalRequests}`);
 * ```
 */
export async function monitorNetworkDuring<T>(
  page: Page,
  operation: () => Promise<T>,
  options: NetworkMonitoringOptions = {},
): Promise<{ result: T; report: NetworkMonitoringReport & { events: NetworkEvent[] } }> {
  const monitor = createNetworkMonitor(page, options);

  await monitor.start();

  try {
    const result = await operation();
    await monitor.stop();
    const report = monitor.getReport();

    return { result, report };
  } catch (error) {
    await monitor.stop();
    throw error;
  }
}
