import { describe, test, expect, vi, beforeEach } from "vitest";
import { createNetworkMonitor } from "../src/network-monitoring";

type Handler = (arg: any) => Promise<void>;

function makeRequest(url: string, method = "GET") {
  return {
    url: vi.fn().mockReturnValue(url),
    method: vi.fn().mockReturnValue(method),
    resourceType: vi.fn().mockReturnValue("fetch"),
    allHeaders: vi.fn().mockResolvedValue({}),
    postData: vi.fn().mockReturnValue(null),
    failure: vi.fn().mockReturnValue({ errorText: "net::ERR_FAILED" }),
  };
}

function makeResponse(request: ReturnType<typeof makeRequest>, headers: Record<string, string>, body: Buffer) {
  return {
    url: vi.fn().mockReturnValue(request.url()),
    status: vi.fn().mockReturnValue(200),
    statusText: vi.fn().mockReturnValue("OK"),
    allHeaders: vi.fn().mockResolvedValue(headers),
    body: vi.fn().mockResolvedValue(body),
    request: vi.fn().mockReturnValue(request),
  };
}

describe("network monitoring regressions (0.1.9)", () => {
  let handlers: Record<string, Handler>;
  let mockPage: any;

  beforeEach(() => {
    handlers = {};
    mockPage = {
      on: vi.fn((event: string, handler: Handler) => (handlers[event] = handler)),
      off: vi.fn(),
    };
  });

  test("getEventsByUrl with a /g pattern returns every match", async () => {
    const monitor = createNetworkMonitor(mockPage);
    await monitor.start();
    for (let i = 0; i < 4; i++) await handlers.request(makeRequest(`https://x.test/api/${i}`));

    const pattern = /\/api\//g;
    expect(monitor.getEventsByUrl(pattern)).toHaveLength(4);
    expect(monitor.getEventsByUrl(/\/api\//y)).toHaveLength(4); // y is dropped too, as in urlFilter
    expect(monitor.getEventsByUrl(pattern)).toHaveLength(4); // and repeatable
    expect(pattern.lastIndex).toBe(0); // the caller's pattern is not mutated
  });

  test("methodFilter is case-insensitive", async () => {
    const monitor = createNetworkMonitor(mockPage, { methodFilter: ["get"] });
    await monitor.start();
    await handlers.request(makeRequest("https://x.test/a", "GET"));
    await handlers.request(makeRequest("https://x.test/b", "POST"));

    const events = monitor.getEvents();
    expect(events).toHaveLength(1);
    expect(events[0].request?.method).toBe("GET");
  });

  test("exportToCsv doubles embedded quotes (RFC 4180)", async () => {
    const monitor = createNetworkMonitor(mockPage);
    await monitor.start();
    const request = makeRequest('https://x.test/search?q="hi"');
    request.failure.mockReturnValue({ errorText: 'bad "thing"' });
    await handlers.request(request);
    await handlers.requestfailed(request);

    const lines = monitor.exportToCsv().split("\n");
    expect(lines[1]).toContain('"https://x.test/search?q=""hi"""');
    expect(lines[2]).toContain('"Request failed: bad ""thing"""');
    // Every field is quoted and no lone quote breaks the row into extra columns
    expect(lines[2].match(/^("([^"]|"")*",){8}"([^"]|"")*"$/)).not.toBeNull();
  });

  test("responses still pair with their request and in-flight entries are released", async () => {
    const monitor = createNetworkMonitor(mockPage);
    await monitor.start();
    const request = makeRequest("https://x.test/api/1");
    // Fire both events without awaiting the request handler first, as Playwright can
    const pendingRequest = handlers.request(request);
    const pendingResponse = handlers.response(makeResponse(request, {}, Buffer.from("")));
    await Promise.all([pendingRequest, pendingResponse]);

    const response = monitor.getEventsByType("response")[0];
    expect(response.request).toBeDefined();
    expect(response.id).toBe(response.request?.id);

    // A requestfailed that follows the response (body failed to load) still pairs with it
    await handlers.requestfailed(request);
    const failed = monitor.getEventsByType("requestfailed")[0];
    expect(failed.id).toBe(response.id);

    // A later response for an unknown request gets its own id instead of an old pairing
    const other = makeRequest("https://x.test/api/2");
    await handlers.response(makeResponse(other, {}, Buffer.from("")));
    const orphan = monitor.getEventsByType("response")[1];
    expect(orphan.request).toBeUndefined();
    expect(orphan.id).not.toBe(response.id);
    await monitor.stop();
  });

  test("size stats use content-length even when bodies are not captured", async () => {
    const monitor = createNetworkMonitor(mockPage); // captureResponseBodies defaults to false
    await monitor.start();
    const a = makeRequest("https://x.test/a");
    const b = makeRequest("https://x.test/b");
    await handlers.request(a);
    await handlers.request(b);
    await handlers.response(makeResponse(a, { "content-length": "100" }, Buffer.alloc(0)));
    await handlers.response(makeResponse(b, { "content-length": "300" }, Buffer.alloc(0)));
    await monitor.stop();

    const report = monitor.getReport();
    expect(report.summary.totalDataTransferred).toBe(400);
    expect(report.performanceMetrics.averageResponseSize).toBe(200);
    expect(report.urlAnalysis.largestResponses[0]).toEqual({ url: "https://x.test/b", size: 300 });
  });

  test("captured bodies are measured in bytes, and binary placeholders are not counted", async () => {
    const monitor = createNetworkMonitor(mockPage, { captureResponseBodies: true });
    await monitor.start();
    const text = makeRequest("https://x.test/text");
    const binary = makeRequest("https://x.test/image");
    await handlers.request(text);
    await handlers.request(binary);
    await handlers.response(makeResponse(text, { "content-type": "text/plain" }, Buffer.from("żółw"))); // 4 chars, 7 bytes
    await handlers.response(makeResponse(binary, { "content-type": "image/png" }, Buffer.alloc(10)));
    await monitor.stop();

    const report = monitor.getReport();
    expect(report.summary.totalDataTransferred).toBe(17);
    expect(report.urlAnalysis.largestResponses).toEqual([
      { url: "https://x.test/image", size: 10 },
      { url: "https://x.test/text", size: 7 },
    ]);
    const csv = monitor.exportToCsv().split("\n");
    expect(csv.find((line) => line.includes("/image") && line.includes("response"))).toContain('"10"');
  });

  test("response headers are read once when bodies are captured", async () => {
    const onError = vi.fn();
    const monitor = createNetworkMonitor(mockPage, { captureResponseBodies: true, onError });
    await monitor.start();
    const request = makeRequest("https://x.test/a");
    const response = makeResponse(request, { "content-type": "application/json" }, Buffer.from("{}"));
    await handlers.request(request);
    await handlers.response(response);
    await monitor.stop();

    expect(response.allHeaders).toHaveBeenCalledTimes(1);
    expect(monitor.getEventsByType("response")[0].response?.body).toBe("{}");
    expect(onError).not.toHaveBeenCalled();
  });
});
