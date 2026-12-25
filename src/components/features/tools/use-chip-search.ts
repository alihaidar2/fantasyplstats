"use client";

import * as React from "react";
import type { FreeHitValue, WildcardValue } from "@/lib/stats/chip-search";
import type { SolveInput } from "@/lib/stats/transfer-plan";
import type { ChipWorkerReply } from "./chips.worker";

export interface ChipSearchState {
  status: "idle" | "searching" | "done" | "failed";
  /** Names what was asked, so answers to an older squad can be told apart. */
  key: string;
  /** Filled in as the worker answers: one Free Hit per gameweek, then the Wildcard. */
  freeHit: FreeHitValue[];
  wildcard: WildcardValue | null;
}

const IDLE: ChipSearchState = { status: "idle", key: "", freeHit: [], wildcard: null };

/** Starts the chip searches' worker on demand, one run at a time. Cancelling ends the worker itself. */
export function useChipSearch() {
  const [search, setSearch] = React.useState<ChipSearchState>(IDLE);
  const worker = React.useRef<Worker | null>(null);

  const stop = React.useCallback(() => {
    worker.current?.terminate();
    worker.current = null;
  }, []);
  React.useEffect(() => stop, [stop]);

  const solve = React.useCallback(
    (input: SolveInput, key: string) => {
      stop();
      setSearch({ ...IDLE, status: "searching", key });
      const fail = () => {
        stop();
        setSearch((now) => ({ ...now, status: "failed" }));
      };
      try {
        const running = new Worker(new URL("./chips.worker.ts", import.meta.url), { type: "module" });
        worker.current = running;
        running.onerror = fail;
        running.onmessage = (event: MessageEvent<ChipWorkerReply>) => {
          if (worker.current !== running) return;
          const reply = event.data;
          if ("error" in reply) return fail();
          if ("freeHit" in reply) return setSearch((now) => ({ ...now, freeHit: [...now.freeHit, reply.freeHit] }));
          if ("wildcard" in reply) return setSearch((now) => ({ ...now, wildcard: reply.wildcard }));
          stop();
          setSearch((now) => ({ ...now, status: "done" }));
        };
        running.postMessage(input);
      } catch {
        fail();
      }
    },
    [stop],
  );

  const cancel = React.useCallback(() => {
    stop();
    setSearch(IDLE);
  }, [stop]);

  return { search, solve, cancel };
}
