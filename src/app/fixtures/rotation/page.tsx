import type { Metadata } from "next";
import Link from "next/link";
import { NextSteps } from "@/components/common/next-steps";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import RotationPlanner from "@/components/features/fixtures/rotation-planner";
import { Card, Message, md } from "@/components/features/matches/md";
import { Band } from "@/components/layout/band";
import { getSnapshot } from "@/lib/data";
import { rotationMetadata } from "@/lib/metadata";
import { nextProjections } from "@/lib/projection-pages";
import { PATHS } from "@/lib/site";
import { RECENT_MATCHES, REGULAR_STARTS } from "@/lib/stats/rotation";
import { buildRotationData } from "@/lib/stats/rotation-data";

export const metadata: Metadata = rotationMetadata;

const EVIDENCE_URL = "https://github.com/alihaidar2/fantasyplstats/blob/master/docs/rotation.md";

const LEAD =
  "Own a cheap goalkeeper or defender from two clubs and start whichever has the easier match. This page finds the clubs whose fixtures fit together best.";

/** The test's figures: docs/rotation.md. Change them only with a new run of scripts/eval-rotation.ts. */
const EVIDENCE = [
  { what: "Starting the easier fixture, against always starting the better one", keepers: ["+0.19", "0.13 to 0.25"], defenders: ["+0.14", "0.10 to 0.17"] },
  { what: "The same, less what the second player's extra cost buys elsewhere", keepers: ["−0.07", "−0.13 to 0.00"], defenders: ["−0.02", "−0.05 to 0.02"] },
  { what: "The same again, counting his points when the first one doesn't play", keepers: ["+0.24", "0.14 to 0.35"], defenders: ["+0.35", "0.29 to 0.40"] },
] as const;

function Evidence() {
  return (
    <Card id="evidence" title="Has rotating paid off?" note="Points a gameweek, with the 95% margin of error in brackets.">
      <div className="grid gap-x-10 gap-y-5 lg:grid-cols-2">
        <table className="w-full self-start text-[15px]">
          <caption className="sr-only">Points a gameweek gained by rotating two cheap players, eight past seasons</caption>
          <thead>
            <tr className="text-right text-sm text-subtle">
              <td />
              <th scope="col" className="pb-2 pl-3 font-semibold">
                Goalkeepers
              </th>
              <th scope="col" className="pb-2 pl-3 font-semibold">
                Defenders
              </th>
            </tr>
          </thead>
          <tbody>
            {EVIDENCE.map((row) => (
              <tr key={row.what} className="border-t border-row-line">
                <th scope="row" className="py-2.5 text-left font-medium">
                  {row.what}
                </th>
                {[row.keepers, row.defenders].map(([value, range], i) => (
                  <td key={i} className="py-2.5 pl-3 text-right align-top whitespace-nowrap">
                    <b className="block font-extrabold">{value}</b>
                    <span className="text-[13px] text-subtle">({range})</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="max-w-prose space-y-3 text-[15px] leading-normal text-fg2">
          <p>
            <b>Choosing by fixture gained a little: about a point every five to seven gameweeks.</b> On its own that
            didn&apos;t cover the money a second playing goalkeeper or defender ties up. What made the pair worth having
            was cover: the second player&apos;s points when the first one didn&apos;t play. The test overstates that part,
            because it couldn&apos;t see which players were already known to be injured.
          </p>
          <p>
            We tried it on every pair of regular goalkeepers at £5.0m or less, and defenders at £4.5m or less, in 40
            stretches of six gameweeks from 2018/19 to 2025/26. Who to start was fixed before each stretch from the
            matches played so far. Clean sheet chance and FPL&apos;s difficulty did equally well. The past doesn&apos;t
            promise the same again, and three clubs were not tested.
          </p>
          <p>
            <a href={EVIDENCE_URL} className={PROSE_LINK_CLASS}>
              How the test was done
            </a>
          </p>
        </div>
      </div>
    </Card>
  );
}

function Method({ cleanSheets }: Readonly<{ cleanSheets: boolean }>) {
  return (
    <Card id="method" title="How it works">
      <ul className="max-w-prose list-disc space-y-2 pl-5 text-[15px] leading-normal text-fg2">
        {cleanSheets && (
          <li>
            <b>Clean sheets</b> uses the site&apos;s own estimate of each club&apos;s attack and defence this season, the
            one behind <Link href={PATHS.projections} className={PROSE_LINK_CLASS}>expected points</Link>. It gives a chance
            of a clean sheet in every match; added up, they are the clean sheets to expect.
          </li>
        )}
        <li>
          <b>Difficulty</b> is FPL&apos;s own rating of each match, from 1 (easiest) to 5 (hardest). It rates the opponent
          and not the club&apos;s own defence.
        </li>
        <li>
          A double gameweek is two chances, so both matches count. A blank is never an easy fixture: the other club starts,
          and if nobody has a match it counts as a hard week, and as a 5 in the average.
        </li>
        <li>
          A regular started (played an hour or more) in at least {REGULAR_STARTS} of his last {RECENT_MATCHES} matches. A
          player who is injured or suspended for the next match is left out.
        </li>
        <li>The address keeps your choices, so you can save or share it.</li>
      </ul>
    </Card>
  );
}

export default function RotationPage() {
  const snapshot = getSnapshot();
  const data = buildRotationData(snapshot, nextProjections(snapshot));

  if (data.next === null) {
    return (
      <div className={md.stack}>
        <Band title="Rotation planner" lead={LEAD} />
        <Message title="The season's last deadline has passed.">
          There are no fixtures left to plan for. This page fills in again once FPL publishes next season&apos;s fixtures.
        </Message>
        <Evidence />
      </div>
    );
  }

  return (
    <>
      <RotationPlanner data={data} lead={LEAD}>
        <Evidence />
        <Method cleanSheets={data.cleanSheets} />
      </RotationPlanner>
      <NextSteps from={PATHS.rotation} />
    </>
  );
}
