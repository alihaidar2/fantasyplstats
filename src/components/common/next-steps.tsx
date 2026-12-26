import { IntentLink } from "@/components/common/intent-link";
import { JsonLd } from "@/components/common/json-ld";
import { PATHS } from "@/lib/site";
import { pageBreadcrumb } from "@/lib/structured-data";

/** What each page a step can lead to does for someone who has just used another. */
const STEPS = {
  [PATHS.planner]: ["Plan your transfers", "Try the move on your own squad, with the money and the points it costs."],
  [PATHS.captain]: ["Compare your captains", "The options in your own squad, side by side."],
  [PATHS.chips]: ["Plan your chips", "What each chip is worth to your squad, and what you have left."],
  [PATHS.compare]: ["Compare players", "Two to four side by side, with the better figure marked."],
  [PATHS.rivals]: ["See your mini-league", "Who your rivals own, and the title race."],
  [PATHS.season]: ["Review your season", "Where your points were won and lost."],
  [PATHS.projections]: ["Expected points", "An estimate for every player, and how good they have been."],
  [PATHS.differentials]: ["Differentials", "Players few managers own."],
  [PATHS.fixtures]: ["Fixture difficulty", "Every club's matches, gameweek by gameweek."],
  [PATHS.schedule]: ["Doubles and blanks", "Which clubs play twice, and which don't play."],
  [PATHS.swings]: ["Fixture swings", "Whose fixtures are about to turn easier or harder."],
  [PATHS.rotation]: ["Rotation pairs", "Two cheap players whose fixtures take turns."],
} as const;

type Step = keyof typeof STEPS;

/** Where to go after each tool and fixture page. */
const NEXT = {
  [PATHS.planner]: [PATHS.captain, PATHS.chips, PATHS.compare],
  [PATHS.compare]: [PATHS.planner, PATHS.projections, PATHS.differentials],
  [PATHS.captain]: [PATHS.planner, PATHS.rivals, PATHS.chips],
  [PATHS.chips]: [PATHS.schedule, PATHS.swings, PATHS.planner],
  [PATHS.rivals]: [PATHS.captain, PATHS.differentials, PATHS.season],
  [PATHS.season]: [PATHS.planner, PATHS.captain, PATHS.rivals],
  [PATHS.fixtures]: [PATHS.swings, PATHS.rotation, PATHS.schedule],
  [PATHS.swings]: [PATHS.planner, PATHS.rotation, PATHS.fixtures],
  [PATHS.rotation]: [PATHS.planner, PATHS.swings, PATHS.fixtures],
  [PATHS.schedule]: [PATHS.chips, PATHS.fixtures, PATHS.planner],
} as const satisfies Record<string, readonly Step[]>;

/**
 * The end of a tool or a fixture page: three pages to go to next, so none of
 * them is a dead end and each can be reached from another's words as well as
 * from the menu. It also says where the page sits, for search engines. Render
 * it as the page's last element.
 */
export function NextSteps({ from, inStack }: Readonly<{ from: keyof typeof NEXT; /** The page's own column already spaces its parts. */ inStack?: boolean }>) {
  return (
    <section aria-labelledby="next-steps" className={inStack ? undefined : "mt-10 md:mt-[52px]"}>
      {from !== PATHS.fixtures && <JsonLd data={pageBreadcrumb(from)} />}
      <h2 id="next-steps" className="sec-title mb-3.5 md:mb-[18px]">
        Where next
      </h2>
      <ul className="grid gap-3 md:grid-cols-3 md:gap-[18px]">
        {NEXT[from].map((href) => {
          const [title, line] = STEPS[href];
          return (
            // The one link covers the card, so it is one tab stop and one big target.
            <li key={href} className="panel relative px-4 py-3.5 md:px-5 md:py-[18px]">
              <IntentLink href={href} className="font-[750] tracking-[-0.02em] text-brand after:absolute after:inset-0 after:rounded-[22px] hover:underline md:after:rounded-card">
                {title} <span aria-hidden>→</span>
              </IntentLink>
              <p className="mt-0.5 text-[15px] leading-normal text-fg2">{line}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
