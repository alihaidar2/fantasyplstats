"use client";

import * as React from "react";
import type { CatchUpSolved, CatchUpTask } from "@/lib/stats/catch-up";
import type { CatchUpReply } from "./catch-up.worker";

/** Solves a task in a worker, one at a time: a newer task ends the older one, whose promise then never settles. */
export function useCatchUp(): (task: CatchUpTask) => Promise<CatchUpSolved> {
  const worker = React.useRef<Worker | null>(null);
  const stop = React.useCallback(() => {
    worker.current?.terminate();
    worker.current = null;
  }, []);
  React.useEffect(() => stop, [stop]);
  return React.useCallback(
    (task) =>
      new Promise((resolve, reject) => {
        stop();
        const running = new Worker(new URL("./catch-up.worker.ts", import.meta.url), { type: "module" });
        worker.current = running;
        const end = () => {
          if (worker.current === running) stop();
        };
        running.onerror = () => {
          end();
          reject(new Error("The search didn't start"));
        };
        running.onmessage = (event: MessageEvent<CatchUpReply>) => {
          end();
          if ("error" in event.data) reject(new Error(event.data.error));
          else resolve(event.data.solved);
        };
        running.postMessage(task);
      }),
    [stop],
  );
}
