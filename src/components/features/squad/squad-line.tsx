// One quiet line for a visitor without a full squad saved in this browser. All
// three wordings are in the static HTML, and data-squad on <html> (set before
// the first paint, see squadScript) picks one or hides the line. No hooks.

import { IntentLink } from "@/components/common/intent-link";
import { PATHS } from "@/lib/site";
import { cn } from "@/lib/utils";
import styles from "./your-squad.module.css";

const LINK = "font-[650] text-fg underline underline-offset-[3px] hover:decoration-2";

/** `gives` ends the sentence: "and this page will show ...". */
export function SquadLine({ gives, className }: Readonly<{ gives: string; className?: string }>) {
  const link = (text: string) => (
    <IntentLink href={PATHS.planner} className={LINK}>
      {text}
    </IntentLink>
  );
  return (
    <div className={cn(styles.line, "text-[15px] text-subtle", className)}>
      <p>
        Play FPL? {link("Import your team")} and this page will show {gives}.
      </p>
      <p data-for="part">
        Your saved squad isn&apos;t full yet. {link("Finish it")} and this page will show {gives}.
      </p>
      <p data-for="old">
        The squad saved here is from another season. {link("Import your new team")} and this page will show {gives}.
      </p>
    </div>
  );
}
