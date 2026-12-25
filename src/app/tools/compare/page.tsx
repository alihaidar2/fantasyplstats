import type { Metadata } from "next";
import { NextSteps } from "@/components/common/next-steps";
import PlayerCompare from "@/components/features/tools/player-compare";
import { getSnapshot } from "@/lib/data";
import { buildPlayerRows } from "@/lib/fpl";
import { pageMetadata } from "@/lib/metadata";
import { playerPath } from "@/lib/site";
import { TOOLS_PATHS } from "@/lib/stats/tools";

export const metadata: Metadata = pageMetadata({
  title: "Compare FPL players side by side",
  description:
    "Compare up to four FPL players side by side: price, ownership, points, form, xG, xA, per-90 stats, bonus, defensive contributions and fixtures.",
  path: TOOLS_PATHS.compare,
});

type Row = ReturnType<typeof buildPlayerRows>[number];

/** The rows of the example: a few of the tool's own, with the same rule for which figure is better. */
const EXAMPLE_ROWS: readonly { label: string; value: (p: Row) => number; text: (n: number) => string; better: "higher" | "lower" }[] = [
  { label: "Price", value: (p) => p.price, text: (n) => `£${n.toFixed(1)}m`, better: "lower" },
  { label: "Points", value: (p) => p.totalPoints, text: String, better: "higher" },
  { label: "Form", value: (p) => p.form, text: (n) => n.toFixed(1), better: "higher" },
];

/** What a comparison looks like, on the two most-owned forwards, for a reader who hasn't picked anyone. */
function Example() {
  const pair = buildPlayerRows(getSnapshot().bootstrap)
    .filter((p) => p.positionId === 4 && p.availability?.status !== "unavailable")
    .sort((a, b) => b.selectedByPercent - a.selectedByPercent || a.id - b.id)
    .slice(0, 2);
  if (pair.length < 2) return null;
  return (
    <div className="panel mt-4 max-w-prose px-4 py-2 md:px-5">
      <table className="tbl">
        <caption className="py-2 text-left text-[15px] text-subtle">An example: the two forwards most managers own</caption>
        <thead>
          <tr>
            <td className="border-t-0!" />
            {pair.map((p) => (
              <th key={p.id} scope="col" className="num">
                <a href={playerPath(p)} className="hover:underline">
                  {p.name}
                </a>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {EXAMPLE_ROWS.map(({ label, value, text, better }) => {
            const [a, b] = pair.map(value);
            const best = a === b ? null : a > b === (better === "higher") ? 0 : 1;
            return (
              <tr key={label}>
                <th scope="row" className="border-t border-row-line">
                  {label}
                </th>
                {[a, b].map((n, i) => (
                  <td key={i} className="num">
                    {i === best ? (
                      <b className="font-extrabold text-brand">
                        {text(n)}
                        <span className="sr-only"> (best)</span>
                      </b>
                    ) : (
                      text(n)
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function ComparePage() {
  // The player data loads from /tools/data.json in the browser. The component draws
  // the page's band too, because the players picked go in it.
  const { generatedAt } = getSnapshot();
  return (
    <>
      <PlayerCompare version={generatedAt} />
      <section aria-labelledby="about-compare" className="mt-10 md:mt-[52px]">
        <h2 id="about-compare" className="sec-title">
          Choosing between players
        </h2>
        <div className="mt-3 flex max-w-prose flex-col gap-3 text-base leading-normal text-fg2">
          <p>
            It is for choosing between players for one place in your Fantasy Premier League squad. Each row is one figure, from price
            and points to expected goals, numbers per 90 minutes and the next fixtures, with the best one marked.
          </p>
          <p>
            It adds nothing up and names no winner. A cheaper player with fewer points can still be the right one: it depends on what
            you would do with the money.
          </p>
        </div>
        <Example />
      </section>
      <NextSteps from={TOOLS_PATHS.compare} />
    </>
  );
}
