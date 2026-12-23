"use client";

import * as React from "react";
import type { SolvedPlans, SolveInput } from "@/lib/stats/transfer-solver";
import type { WorkerReply } from "./best-plan.worker";

export type Search =
  | { status: "idle" }
  | { status: "searching"; since: number }
  | { status: "failed"; message: string }
  /** `key` names what was asked, so an answer to an older question can be told apart. */
  | { status: "done"; plans: SolvedPlans; input: SolveInput; key: string };

const FAILED = "The search didn't finish. Try again, or allow fewer transfers.";

/** Starts the solver's worker on demand, one search at a time. Cancelling ends the worker itself. */
export function useBestPlan() {
  const [search, setSearch] = React.useState<Search>({ status: "idle" });
  const worker = React.useRef<Worker | null>(null);

  const stop = React.useCallback(() => {
    worker.current?.terminate();
    worker.current = null;
  }, []);
  React.useEffect(() => stop, [stop]);

  const solve = React.useCallback(
    (input: SolveInput, key: string) => {
      stop();
      setSearch({ status: "searching", since: Date.now() });
      const fail = () => {
        stop();
        setSearch({ status: "failed", message: FAILED });
      };
      try {
        const running = new Worker(new URL("./best-plan.worker.ts", import.meta.url), { type: "module" });
        worker.current = running;
        running.onerror = fail;
        running.onmessage = (event: MessageEvent<WorkerReply>) => {
          if (worker.current !== running) return;
          if ("error" in event.data) return fail();
          stop();
          setSearch({ status: "done", plans: event.data.plans, input, key });
        };
        running.postMessage(input);
      } catch {
        fail();
      }
    },
    [stop],
  );

  const reset = React.useCallback(() => {
    stop();
    setSearch({ status: "idle" });
  }, [stop]);

  return { search, solve, reset };
}
