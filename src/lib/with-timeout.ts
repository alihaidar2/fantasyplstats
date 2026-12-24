/**
 * The caller's signal, or a timeout. By hand, because `AbortSignal.any` needs
 * Safari 17.4: without it every request on an older iPhone would fail.
 */
export function withTimeout(signal: AbortSignal, ms: number): { signal: AbortSignal; done: () => void } {
  const both = new AbortController();
  const abort = () => both.abort();
  const timer = setTimeout(abort, ms);
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });
  return {
    signal: both.signal,
    done: () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    },
  };
}
