import type { Metadata } from "next";
import Link from "next/link";
import { NextSteps } from "@/components/common/next-steps";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import CaptainPicker from "@/components/features/tools/captain-picker";
import { Band } from "@/components/layout/band";
import { exampleSquad } from "@/lib/chip-pages";
import { getSnapshot } from "@/lib/data";
import { nextDeadline } from "@/lib/home";
import { pageMetadata } from "@/lib/metadata";
import { seasonOf } from "@/lib/recap/context";
import { PATHS } from "@/lib/site";
import { CAPTAIN_TEST } from "@/lib/stats/captain-test";
import { nearDeadlines } from "@/lib/stats/saved-squad";
import { TOOLS_PATHS } from "@/lib/stats/tools";

export function generateMetadata(): Metadata {
  const next = nextDeadline(getSnapshot().bootstrap.events);
  return pageMetadata({
    title: `FPL captain options${next ? ` for Gameweek ${next.gameweek}` : ""}, compared`,
    description:
      "Compare the captain options in your own FPL squad: expected points, start chance, opponent, penalties, news, and who elite managers and creators captain.",
    path: TOOLS_PATHS.captain,
  });
}

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(1)}`;
const range = (i: { low: number; high: number }) => `${signed(i.low)} to ${signed(i.high)}`;

export default function CaptainPage() {
  const snapshot = getSnapshot();
  const { real, drawn } = CAPTAIN_TEST;
  const rows = [
    { against: "The squad's most-owned player", real: real.owned, drawn: drawn.owned },
    { against: "Its most-owned midfielder or forward", real: real.attacker, drawn: drawn.attacker },
    { against: "The game's most-captained player, when owned", real: real.crowd, drawn: null },
    { against: "The captain the manager chose", real: real.manager, drawn: null },
  ];

  return (
    <div className="flex flex-col gap-10 [--stack-gap:40px] md:gap-[52px] md:[--stack-gap:52px]">
      <Band
        title="Captain comparison"
        lead="The captain options in your own squad for the next gameweek, side by side: what is expected of them, who they play, and who else is captaining them. The page doesn't pick one, because the site tested whether it could and found no reliable gain."
        actions={
          <>
            <Link href={TOOLS_PATHS.planner} className="btn btn-brand">
              Squad planner
            </Link>
            <a href="#captain-test" className="btn">
              What the test found
            </a>
          </>
        }
      />
      {/* The squad and the players' figures load in the browser, from /tools/data.json and /tools/captain/data.json. */}
      <CaptainPicker version={snapshot.generatedAt} season={seasonOf(snapshot)} deadlines={nearDeadlines(snapshot.bootstrap.events)} example={exampleSquad(snapshot)} />

      <section aria-labelledby="captain-risk" className="flex flex-col gap-3">
        <h2 id="captain-risk" className="sec-title">
          What going against the crowd does
        </h2>
        <div className="flex max-w-prose flex-col gap-3 text-base leading-normal text-fg2">
          <p>
            When most of your rivals captain a player and you do too, his score hardly moves you against them: it counts double for everyone. When you
            captain someone else, your rank moves with the gap between the two. If yours scores 10 and theirs 2, you gain 8 points on each of them. If it
            is the other way round, you lose 8.
          </p>
          <p>
            So a less popular captain makes your rank swing further, up and down alike. That is more risk, not more points. It can suit a manager who
            needs to make up ground and is ready to fall further behind, but it is no better on average unless the player himself is.
          </p>
        </div>
      </section>

      <section aria-labelledby="captain-test" className="flex flex-col gap-4">
        <h2 id="captain-test" className="sec-title">
          Does the highest expected points make the best captain?
        </h2>
        <div className="flex max-w-prose flex-col gap-3 text-base leading-normal text-fg2">
          <p>
            Not reliably. The question and the rule for an answer were written down before the test was run: the page could name a pick only if captaining
            the player with the site&apos;s highest expected points clearly beat captaining the most-owned or most-captained one, both in {real.season} and in
            earlier seasons. It did not.
          </p>
        </div>
        <div className="panel px-4 py-2 md:px-5">
          <div className="scroll-x" role="group" tabIndex={0} aria-label="What the captaincy test found">
            <table className="tbl">
              <caption className="sr-only">Points a gameweek gained or lost by captaining the highest expected points</caption>
              <thead>
                <tr>
                  <th scope="col" className="whitespace-normal!">
                    Compared with captaining
                  </th>
                  <th scope="col" className="num pl-3! whitespace-normal!">
                    {real.season}
                    <small className="block text-xs font-normal">real squads</small>
                  </th>
                  <th scope="col" className="num pl-3! whitespace-normal!">
                    Earlier
                    <small className="block text-xs font-normal">made-up squads</small>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.against}>
                    <th scope="row" className="as-cell whitespace-normal!">{row.against}</th>
                    {[row.real, row.drawn].map((i, n) => (
                      <td key={n} className="num">
                        {i ? (
                          <>
                            <b className="font-[750]">{signed(i.value)}</b>
                            <small className="block text-subtle">{range(i)}</small>
                          </>
                        ) : (
                          <small className="text-subtle">not known</small>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="flex max-w-prose flex-col gap-3 text-base leading-normal text-fg2">
          <p>
            Points a gameweek, the player&apos;s score counted once, which is what an armband adds. Under each is the range the true figure probably lies in.
          </p>
          <p>
            <b className="font-[650] text-fg">In {real.season}</b> it did worse, though the range includes no difference. These are the {real.managers} tracked
            managers&apos; own squads in Gameweeks {real.from} to {real.to}, with only what was known at each deadline. It named someone other than the
            most-owned player in {Math.round(real.differ * 100)}% of the {real.squads} squads, mostly in three of the {real.gameweeks} gameweeks, so a few
            matches decided it.
          </p>
          <p>
            <b className="font-[650] text-fg">In the earlier seasons</b>, {drawn.seasons}, it did better, over {drawn.gameweeks} gameweeks. That count is flattering: the
            site&apos;s minutes model learned from those same seasons, and the squads were drawn at random by ownership because nobody&apos;s real ones are
            recorded.
          </p>
          <p>
            Two answers that disagree are not a reason to name a pick. How the figures themselves are made and graded is on the{" "}
            <Link href={PATHS.projections} className={PROSE_LINK_CLASS}>
              expected points page
            </Link>
            .
          </p>
        </div>
      </section>
      <NextSteps from={TOOLS_PATHS.captain} inStack />
    </div>
  );
}
