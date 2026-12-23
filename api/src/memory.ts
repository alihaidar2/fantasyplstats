// The API's memory: a cache and a rate limiter. Both live in one running
// instance. Azure starts and stops instances as it likes, so neither is
// shared or permanent: the cache saves repeat requests to FPL, and the rate
// limit is best-effort.

export interface Cache {
  /** The stored value, or the load's result, stored for `ttlMs`. Callers who ask while it loads share the one load. */
  get<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T>;
  size(): number;
}

export function createCache({ now = Date.now, maxEntries = 2_000 }: { now?: () => number; maxEntries?: number } = {}): Cache {
  const entries = new Map<string, { expires: number; value: Promise<unknown> }>();
  return {
    get<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
      const hit = entries.get(key);
      if (hit && hit.expires > now()) return hit.value as Promise<T>;
      const entry = { expires: now() + ttlMs, value: load() };
      entries.delete(key);
      entries.set(key, entry);
      // The oldest go first: a Map keeps the order things were added in.
      while (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
      // A failure isn't kept: the next caller tries again.
      entry.value.catch(() => {
        if (entries.get(key) === entry) entries.delete(key);
      });
      return entry.value;
    },
    size: () => entries.size,
  };
}

export interface RateLimiter {
  /** Counts a request; false when the caller, or everyone together, has had their share of this window. */
  allow(caller: string): boolean;
}

export function createRateLimiter({
  now = Date.now,
  windowMs = 60_000,
  perCaller = 20,
  total = 120,
}: { now?: () => number; windowMs?: number; perCaller?: number; total?: number } = {}): RateLimiter {
  let windowStart = now();
  let all = 0;
  // Emptied every window, so a caller's address is held for a minute at most.
  let callers = new Map<string, number>();
  return {
    allow(caller) {
      if (now() - windowStart >= windowMs) {
        windowStart = now();
        all = 0;
        callers = new Map();
      }
      const count = callers.get(caller) ?? 0;
      if (count >= perCaller || all >= total) return false;
      callers.set(caller, count + 1);
      all++;
      return true;
    },
  };
}

/**
 * Who is calling, from the proxy's X-Forwarded-For ("client, proxy", each
 * perhaps with a port). A caller can put anything in the header, which is why
 * the limiter also has a total.
 */
export function callerOf(forwardedFor: string | null): string {
  const first = forwardedFor?.split(",")[0].trim() ?? "";
  const ip = /^\d{1,3}(\.\d{1,3}){3}(?=:|$)/.exec(first)?.[0] ?? first;
  return ip.slice(0, 64) || "unknown";
}
