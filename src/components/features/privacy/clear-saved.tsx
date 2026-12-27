"use client";

import * as React from "react";
import { clearSavedItems } from "@/lib/browser-storage";

// The privacy page's button to clear what the site has saved. It asks once,
// in place, because a squad that took a while to build goes too.

type Step = "idle" | "asked" | "cleared" | "blocked";

const SAID: Partial<Record<Step, string>> = {
  cleared: "Done. Everything in the list above is gone from this browser.",
  blocked: "Your browser doesn't let this site save anything, so there was nothing to clear.",
};

export function ClearSaved() {
  const [step, setStep] = React.useState<Step>("idle");
  const first = React.useRef<HTMLButtonElement>(null);
  const confirm = React.useRef<HTMLButtonElement>(null);
  const finish = (next: Step) => {
    setStep(next);
    first.current?.focus();
  };

  // The question comes with the focus on its answer.
  React.useEffect(() => {
    if (step === "asked") confirm.current?.focus();
  }, [step]);

  return (
    <div className="mt-4 grid justify-items-start gap-3">
      <button ref={first} type="button" className="btn" aria-expanded={step === "asked"} onClick={() => setStep(step === "asked" ? "idle" : "asked")}>
        Clear everything saved here
      </button>
      {step === "asked" && (
        <div role="group" aria-label="Clear everything?" className="well flex flex-wrap items-center gap-2.5 p-3.5">
          <p className="mr-1 font-[650] text-fg">This removes your squad, watchlist and the rest. It can&apos;t be undone.</p>
          <button ref={confirm} type="button" className="btn btn-brand" onClick={() => finish(clearSavedItems(() => window.localStorage) ? "cleared" : "blocked")}>
            Clear it
          </button>
          <button type="button" className="btn" onClick={() => finish("idle")}>
            Keep it
          </button>
        </div>
      )}
      <p role="status" className="font-[650] text-fg empty:hidden">
        {SAID[step]}
      </p>
    </div>
  );
}
