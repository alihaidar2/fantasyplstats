import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withTimeout } from "../src/lib/with-timeout";

describe("a request's time limit", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("ends the request when the time is up, or when the caller gives up", () => {
    const late = withTimeout(new AbortController().signal, 1000);
    vi.advanceTimersByTime(999);
    expect(late.signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(late.signal.aborted).toBe(true);

    const caller = new AbortController();
    const left = withTimeout(caller.signal, 1000);
    caller.abort();
    expect(left.signal.aborted).toBe(true);
    expect(withTimeout(caller.signal, 1000).signal.aborted).toBe(true);
  });

  it("leaves nothing behind once the answer is in", () => {
    const caller = new AbortController();
    const limit = withTimeout(caller.signal, 1000);
    limit.done();
    expect(vi.getTimerCount()).toBe(0);
    caller.abort();
    expect(limit.signal.aborted).toBe(false);
  });
});
