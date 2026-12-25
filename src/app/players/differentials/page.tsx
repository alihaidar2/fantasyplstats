import type { Metadata } from "next";
import Link from "next/link";
import { FxKey } from "@/components/common/fx";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import css from "@/components/features/differentials/differentials.module.css";
import { DifferentialsTable } from "@/components/features/differentials/differentials-table";
import { BandFigures, EmptyState, HubPage, Section } from "@/components/features/players-hub/hub-ui";
import { getGroupOwnership, getSnapshot } from "@/lib/data";
import { buildDifferentials, MIN_POINTS, MIN_POINTS3 } from "@/lib/differential-pages";
import { formatUpdatedAt } from "@/lib/fpl";
import { pageMetadata } from "@/lib/metadata";
import { PATHS } from "@/lib/site";
import { OWNERSHIP_LIMITS, type DifferentialsData } from "@/lib/stats/differentials";
import { DIFFERENTIALS_TEST as TEST, type Range } from "@/lib/stats/differentials-evidence";
import { FIRST_PROJECTED_GAMEWEEK, whyNoProjections, type NoProjectionsReason } from "@/lib/stats/projections";

const METHOD_URL = "https://github.com/alihaidar2/fantasyplstats/blob/master/docs/differentials.md";

export const metadata: Metadata = pageMetadata({
  title: "FPL differentials: low-owned players by expected points",
  description:
    "Fantasy Premier League players owned by 5%, 10% or 15% of managers or fewer, with expected points, start chance and fixtures, and a test of how differentials have scored over 130 gameweeks.",
  path: PATHS.differentials,
});

const WHY: Record<NoProjectionsReason, string> = {
  over: "The list is for the next gameweek, and FPL names none. It comes back with the new season.",
  constants: "The list is ordered by expected points, which are being checked against this season's scoring rules.",
  early: `The list is ordered by expected points, which start with Gameweek ${FIRST_PROJECTED_GAMEWEEK}, once every club has played enough to be rated.`,
};

const signed = (value: number, digits: number) => {
  const text = Math.abs(value).toFixed(digits);
  return Number(text) === 0 ? text : `${value > 0 ? "+" : "−"}${text}`;
};
/** "−0.1 (−0.6 to +0.4)". */
const difference = ([value, low, high]: Range, scale = 1, digits = 1) =>
  [signed(value * scale, digits), `(${signed(low * scale, digits)} to ${signed(high * scale, digits)})`] as const;
const percentOf = (range: Range) => `${Math.round(range[0] * 100)}%`;
const inText = (range: Range) => difference(range).join(" ");

const TEST_ROWS: { key: keyof typeof TEST.rows; label: string; percent?: boolean }[] = [
  { key: "points", label: "Points a gameweek" },
  { key: "returns", label: "Scored, assisted or, for keepers and defenders, kept a clean sheet", percent: true },
  { key: "hauls", label: "10 points or more", percent: true },
  { key: "blanks", label: "2 points or fewer", percent: true },
  { key: "spread", label: "Spread of the scores (standard deviation)" },
];

/** The band's main thing: the highest expected points under each limit. */
function Highest({ data }: Readonly<{ data: DifferentialsData }>) {
  return (
    <BandFigures
      label="Highest expected points by ownership"
      caption={`Highest expected points, Gameweek ${data.gameweeks[0]}`}
      figures={OWNERSHIP_LIMITS.map((limit) => {
        const top = data.rows.find((row) => row[5] <= limit * 10);
        return {
          label: `Up to ${limit}%`,
          value: top ? (top[6] / 100).toFixed(1) : "–",
          note: top && `${top[1]}, ${data.clubs[top[2]].short}`,
          href: "#list",
        };
      })}
    />
  );
}

function Case({ title, points, children }: Readonly<{ title: string; points: number; children: React.ReactNode }>) {
  return (
    <div className={css.case}>
      <h3>{title}</h3>
      {/* A picture of the sentence under it. */}
      <div className={css.rivals} aria-hidden>
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} className={i === 9 ? undefined : points > 0 ? css.gain : css.loss}>
            {i === 9 ? "0" : signed(points, 0)}
          </span>
        ))}
      </div>
      <p>{children}</p>
    </div>
  );
}

// Low-owned players by expected points. src/lib/differential-pages.ts builds
// the rows, src/lib/stats/differentials.ts filters them in the browser, and
// the test the last section reports is in docs/differentials.md.
export default function DifferentialsPage() {
  const snapshot = getSnapshot();
  const { gameweek: counted, groups } = getGroupOwnership();
  const data = buildDifferentials(snapshot, groups);
  const reason = whyNoProjections(snapshot);

  return (
    <HubPage
      path={PATHS.differentials}
      title="Differentials"
      intro={<p>Players few managers own, by expected points. Set how rare, which position and what price.</p>}
      note={
        data && (
          <>
            As of <time dateTime={snapshot.generatedAt}>{formatUpdatedAt(snapshot.generatedAt)}</time>. Expected points are estimates:{" "}
            <Link href={PATHS.projections} prefetch={false}>
              how they are made and how they have done
            </Link>
            .
          </>
        )
      }
      aside={data && data.rows.length > 0 && <Highest data={data} />}
    >
      {!data ? (
        <EmptyState title="No differentials yet.">
          <p>{WHY[reason ?? "early"]}</p>
        </EmptyState>
      ) : (
        <Section
          id="list"
          title={`Low-owned players, Gameweek ${data.gameweeks[0]}`}
          description={
            <>
              Everyone owned by 15% or fewer with at least {MIN_POINTS} expected points in the gameweek, or {MIN_POINTS3} over the next three.
              {counted !== null &&
                ` Proven managers and the top 1,000 are as counted at the Gameweek ${counted} deadline: a player few own overall can be in most of their teams.`}
            </>
          }
        >
          <DifferentialsTable data={data} />
          <FxKey className="mt-4 hidden md:flex" />
        </Section>
      )}

      <Section id="what" title="What a differential does">
        <div className={css.cases}>
          <Case title="He scores 10" points={10}>
            Say one in ten of your rivals owns him. You gain 10 points on nine of them and nothing on the tenth. Had nine in ten owned him, you would have gained on one.
          </Case>
          <Case title="He scores 2, and the popular player you left out scores 10" points={-8}>
            If the other nine own that popular player, you lose 8 points to each of them. It happens often: in the test below, low-owned players scored 2 or fewer{" "}
            {Math.round(TEST.rows.blanks[0][0] * 100)}% of the time.
          </Case>
        </div>
        <p className="mt-4 max-w-prose text-[15px] leading-normal text-fg2">
          So a differential moves you further from your rivals, up or down. That helps when you are behind and need them to miss something, and it puts a lead at risk. What
          counts is who your own rivals have:{" "}
          <Link href={PATHS.rivals} prefetch={false} className={PROSE_LINK_CLASS}>
            rival analysis
          </Link>{" "}
          shows that for a mini-league.
        </p>
      </Section>

      <Section
        id="test"
        title="Do they score as well as popular players?"
        description={`Tested on ${TEST.gameweeks} gameweeks: 2023/24 to 2025/26, and 2026/27 up to Gameweek ${TEST.throughGameweek}.`}
      >
        <div className="max-w-prose space-y-2 text-[15px] leading-normal text-fg2">
          <p>
            <b className="font-bold text-fg">About as well, on average, and no better.</b> Before each gameweek, from what was known then, the test took the {TEST.picks}{" "}
            players owned by 10% or fewer with the most expected points. It set each beside the players in his position within £{TEST.priceGap}m of his price whom more than{" "}
            {TEST.popularOver}% owned.
          </p>
        </div>
        <table className={`${css.test} my-4`}>
          <caption className="sr-only">Low-owned players against popular ones at a similar price, with 95% intervals on the difference</caption>
          <thead>
            <tr>
              <th scope="col">Per player</th>
              <th scope="col">Low-owned</th>
              <th scope="col">Popular</th>
              <th scope="col">Difference</th>
            </tr>
          </thead>
          <tbody>
            {TEST_ROWS.map(({ key, label, percent }) => {
              const [low, popular, gap] = TEST.rows[key];
              const text = (range: Range) => (percent ? `${Math.round(range[0] * 100)}%` : range[0].toFixed(1));
              const [value, interval] = percent ? difference(gap, 100, 0) : difference(gap);
              return (
                <tr key={key}>
                  <th scope="row">{label}</th>
                  <td>{text(low)}</td>
                  <td>{text(popular)}</td>
                  <td>
                    {value} <small>{interval}</small>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <ul className="max-w-prose list-disc space-y-2 pl-5 text-[15px] leading-normal text-fg2">
          <li>
            In brackets are 95% intervals. All but one include zero, so they show no difference either way. At 5% ownership the gap in points was {inText(TEST.at5)}, at 15% it was{" "}
            {inText(TEST.at15)}.
          </li>
          <li>
            The exception: low-owned players scored 2 or fewer less often. Part of that is that fewer of them didn&apos;t play at all ({percentOf(TEST.didNotPlay[0])} against{" "}
            {percentOf(TEST.didNotPlay[1])}). It didn&apos;t bring them more points on average that the test can show.
          </li>
          <li>
            Their scores didn&apos;t swing more than popular players&apos; scores. The risk in a differential comes from your rivals not having him, not from the player.
          </li>
          <li>
            The model may rate them too high beside popular players. It had expected them to score more, by {inText(TEST.expectedDifference)} points a gameweek; they came out{" "}
            {inText(TEST.rows.points[2])}. The test is too small to say whether that shortfall is chance. So a higher figure here than a popular player&apos;s is weak evidence that
            he will score more.
          </li>
          <li>
            Expected points did pick better among low-owned players than form did: {TEST.byExpectedPoints[0].toFixed(1)} points a gameweek against {TEST.byForm[0].toFixed(1)}, a
            gap of {inText(TEST.expectedPointsMinusForm)}.
          </li>
          <li>
            The test can&apos;t see past injury news, so some of the popular players were known to be out. Against those who had started their club&apos;s last three matches the gap was{" "}
            {inText(TEST.againstRegulars)}.
          </li>
        </ul>
        <p className="mt-4 text-[15px]">
          <a href={METHOD_URL} className={PROSE_LINK_CLASS}>
            The method and every result
          </a>
        </p>
      </Section>
    </HubPage>
  );
}
