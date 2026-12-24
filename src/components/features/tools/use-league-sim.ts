"use client";

import * as React from "react";
import type { SimInput, SimResult } from "@/lib/stats/league-sim/engine";
import type { SimReply } from "./league-sim.worker";

export type Simulation = { status: "running" } | { status: "failed" } | { status: "done"; result: SimResult };

const RUNNING = { status: "running" } as const;

/**
 * Simulates a league in a worker whenever the input changes; null input runs
 * nothing. An answer to an older input is dropped with its worker.
 */
export function useLeagueSim(input: SimInput | null): Simulation {
  const [answer, setAnswer] = React.useState<{ input: SimInput; simulation: Simulation } | null>(null);

  React.useEffect(() => {
    if (!input) return;
    let worker: Worker | null = null;
    const finish = (simulation: Simulation) => {
      worker?.terminate();
      worker = null;
      setAnswer({ input, simulation });
    };
    try {
      worker = new Worker(new URL("./league-sim.worker.ts", import.meta.url), { type: "module" });
      worker.onerror = () => finish({ status: "failed" });
      worker.onmessage = (event: MessageEvent<SimReply>) => finish("error" in event.data ? { status: "failed" } : { status: "done", result: event.data.result });
      worker.postMessage(input);
    } catch {
      // No workers here (a very old browser, or a blocked script).
      queueMicrotask(() => finish({ status: "failed" }));
    }
    return () => {
      worker?.terminate();
      worker = null;
    };
  }, [input]);

  return answer && answer.input === input ? answer.simulation : RUNNING;
}
