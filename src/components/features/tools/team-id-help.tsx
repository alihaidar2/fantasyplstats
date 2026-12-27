// How to find an FPL team id: the same steps wherever a page asks for one (the
// planner and the pages that share its import, the Mini-league hub, Your
// season). The FPL app has no address bar, so the steps start in a browser.

import * as React from "react";
import { cn } from "@/lib/utils";

/** `children`: what the page does with the id. `grass`: it stands on the green band, not on a card. */
export function TeamIdHelp({ id, grass = false, children }: Readonly<{ id: string; grass?: boolean; children: React.ReactNode }>) {
  const strong = cn("font-[650]", grass ? "text-white" : "text-fg");
  return (
    <div id={id} className={cn("max-w-[60ch] text-sm leading-normal", grass ? "text-white/90" : "text-subtle")}>
      <p className={strong}>To find your id:</p>
      <ol className="list-decimal pl-5">
        <li>
          Sign in at <span className="wrap-anywhere">fantasy.premierleague.com</span> in a web browser. The FPL app doesn&apos;t show the id.
        </li>
        <li>Open Points.</li>
        <li>
          Your id is the number after /entry/ in the address: …/entry/<span className={strong}>1234567</span>/… You can paste the whole address
          here.
        </li>
      </ol>
      <p className="mt-1.5">No password is needed. {children}</p>
    </div>
  );
}

/**
 * What is wrong with the id, right under its field, and brought into sight: a phone's tab bar can be over it.
 * `grass`: it stands on the green band, not on a card.
 */
export function TeamIdError({ id, grass = false, children }: Readonly<{ id: string; grass?: boolean; children: React.ReactNode }>) {
  const box = React.useRef<HTMLParagraphElement>(null);
  // In braces: some browsers' scrollIntoView returns a promise, which React would take for the effect's clean-up.
  React.useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <p
      ref={box}
      id={id}
      role="alert"
      className={cn("flex gap-2 px-3.5 py-3 text-[15px] font-[650]", grass ? "panel mt-3 rounded-[14px]! text-danger!" : "rounded-[14px] bg-sunk text-danger")}
    >
      <span aria-hidden>✕</span>
      <span>{children}</span>
    </p>
  );
}
