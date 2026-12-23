import { describe, expect, it } from "vitest";
import { createVersionedRequest, stateForVersion, type Versioned } from "../src/lib/stats/versioned-request";

/** A loader whose requests are settled by hand, in any order. */
function manualLoader() {
  const calls: { version: string; resolve: (value: string) => void; reject: (error: Error) => void }[] = [];
  const fetchVersion = (version: string) =>
    new Promise<string>((resolve, reject) => {
      calls.push({ version, resolve, reject });
    });
  return { calls, fetchVersion };
}

describe("createVersionedRequest", () => {
  it("shares one request between callers asking for the same version", async () => {
    const { calls, fetchVersion } = manualLoader();
    const request = createVersionedRequest(fetchVersion);

    const first = request.load("a");
    const second = request.load("a");
    expect(calls).toHaveLength(1);

    calls[0].resolve("data-a");
    expect(await first).toBe("data-a");
    expect(await second).toBe("data-a");

    // Still shared once it has arrived.
    expect(await request.load("a")).toBe("data-a");
    expect(calls).toHaveLength(1);
  });

  it("fetches again for a new version and never hands back the old one's data", async () => {
    const { calls, fetchVersion } = manualLoader();
    const request = createVersionedRequest(fetchVersion);

    const old = request.load("a");
    calls[0].resolve("data-a");
    await old;

    const next = request.load("b");
    expect(calls.map((c) => c.version)).toEqual(["a", "b"]);
    calls[1].resolve("data-b");
    expect(await next).toBe("data-b");
  });

  it("doesn't cache a failure: the next call fetches again", async () => {
    const { calls, fetchVersion } = manualLoader();
    const request = createVersionedRequest(fetchVersion);

    const failed = request.load("a");
    calls[0].reject(new Error("HTTP 503"));
    await expect(failed).rejects.toThrow("HTTP 503");

    const retried = request.load("a");
    expect(calls).toHaveLength(2);
    calls[1].resolve("data-a");
    expect(await retried).toBe("data-a");
  });

  it("keeps the newer request when an older one answers late", async () => {
    const { calls, fetchVersion } = manualLoader();
    const request = createVersionedRequest(fetchVersion);

    const old = request.load("a");
    const next = request.load("b");

    // The old request arrives after the new one was started: each caller gets its own version.
    calls[0].resolve("data-a");
    expect(await old).toBe("data-a");
    expect(request.load("b")).toBe(next);
    expect(calls).toHaveLength(2);

    calls[1].resolve("data-b");
    expect(await next).toBe("data-b");
    expect(await request.load("b")).toBe("data-b");
    expect(calls).toHaveLength(2);
  });

  it("keeps the newer request when an older one fails late", async () => {
    const { calls, fetchVersion } = manualLoader();
    const request = createVersionedRequest(fetchVersion);

    const old = request.load("a");
    const next = request.load("b");
    calls[0].reject(new Error("network"));
    await expect(old).rejects.toThrow("network");

    expect(request.load("b")).toBe(next);
    expect(calls).toHaveLength(2);
  });
});

describe("stateForVersion", () => {
  const stored: Versioned<string> = { version: "a", state: "ready-a" };

  it("returns the stored result for the version it was requested for", () => {
    expect(stateForVersion(stored, "a", "loading")).toBe("ready-a");
  });

  it("falls back when the version has changed, or nothing is stored", () => {
    expect(stateForVersion(stored, "b", "loading")).toBe("loading");
    expect(stateForVersion(undefined, "a", "loading")).toBe("loading");
  });
});
