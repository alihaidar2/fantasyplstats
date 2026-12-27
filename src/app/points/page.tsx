import type { Metadata } from "next";
import Link from "next/link";
import { Shirt } from "@/components/common/shirt";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { PointsTable } from "@/components/features/live/points-table";
import { ScoringTable } from "@/components/features/live/scoring-table";
import { LIVE_PATHS, PlayerLink, Points } from "@/components/features/live/shared";
import { Card, Group, Message, md } from "@/components/features/matches/md";
import { formatUpdatedAt } from "@/lib/fpl";
import { getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import { bonusCheck } from "@/lib/stats/live";
import { buildPointsPage, pointAction, POSITION_IDS, type PointsPage, type PositionId, type RuleRow } from "@/lib/stats/live-points";
import { checkScoringRules, SCORING_RULES_SOURCE, scoringTable, type ScoringCheck, type ScoringRow } from "@/lib/stats/scoring-rules";
import { seasonOf } from "@/lib/recap/context";
import { Band } from "@/components/layout/band";

export const metadata: Metadata = pageMetadata({
  title: "How FPL points work: scoring by position",
  description:
    "How FPL scores players by position: goals, assists, clean sheets, saves, defensive contributions, cards and bonus, in one table, checked against the points awarded this season.",
  path: LIVE_PATHS.points,
});

const POSITION_NAMES = { 1: "goalkeepers", 2: "defenders", 3: "midfielders", 4: "forwards" } as const;

/** Rules the data only bounds: thresholds seen as a range, or several fits. */
function openQuestions(rows: RuleRow[]): string[] {
  const out: string[] = [];
  for (const row of rows) {
    for (const p of POSITION_IDS) {
      const { rule, detail } = row.cells[p];
      const ranged =
        rule.kind === "every-ambiguous" ||
        rule.kind === "conflict" ||
        (rule.kind === "step" && rule.levels.some((l, i) => i > 0 && l.from !== rule.levels[i - 1].to + 1));
      if (ranged) out.push(`${row.label}, ${POSITION_NAMES[p]}: ${detail}`);
    }
  }
  return out;
}

function cleanSheetText({ from, to }: PointsPage["cleanSheetMinutes"]): string {
  if (from !== null && to !== null && from === to) {
    return `A clean sheet needs at least ${to} minutes on the pitch: every player with one played ${to} or more, and players who played ${to - 1} or fewer in a match their club kept a clean sheet didn't get one.`;
  }
  if (from !== null && to !== null) {
    return `A clean sheet needs somewhere between ${from} and ${to} minutes on the pitch: the fewest minutes seen with one is ${to}, and the most seen without one (in a match the club kept a clean sheet) is ${from - 1}.`;
  }
  if (to !== null) return `The fewest minutes seen with a clean sheet is ${to}.`;
  return "The data doesn't show yet how many minutes a clean sheet needs.";
}

function NoData() {
  return (
    <Message title="No points to learn from yet.">
      This page is built from the points FPL awards, using its points breakdown for the current gameweek, so it fills
      in once the first gameweek kicks off.
    </Message>
  );
}

/** The words the site's pages use, in plain ones, for someone new to the game. */
const TERMS: readonly (readonly [term: string, meaning: string])[] = [
  ["Gameweek (GW)", "One round of matches. Changes to your team count for it if you make them before its deadline."],
  ["Double and blank", "In a double gameweek a club plays twice; in a blank it doesn't play."],
  ["Free transfer, hit", "You get one free transfer each gameweek and can save up to five. Each one past those costs 4 points: a hit."],
  ["Chip", "A one-off boost: Wildcard, Free Hit, Bench Boost or Triple Captain. One at most in a gameweek."],
  ["Expected points", "This site's estimate of what a player will score. It is an average of what could happen, so he will often score more or less."],
  ["xG, xA, xGI", "Expected goals and expected assists: how many a player's chances, and the ones he made for others, would usually bring. xGI is the two added up."],
  ["Form", "FPL's figure: a player's average points a match over the last 30 days."],
  ["BPS and bonus", "FPL scores every action in a match in its bonus points system (BPS). The best three players get 3, 2 and 1 bonus points."],
  ["Defensive contribution", "Tackles, interceptions, blocks and clearances, and for midfielders and forwards ball recoveries too. Enough in one match earn points: the table above shows how many."],
  ["ICT index", "FPL's rating of a player's influence, creativity and threat."],
  ["Difficulty, 1 to 5", "FPL's rating of how hard a match is for a club: 1 is the easiest."],
  ["Differential", "A player few managers own, so his points move you up more."],
  ["Template team", "The squad you get by picking the players most managers own."],
  ["Effective ownership", "How many managers a player counts for: once for each who starts him, twice for each who captains him."],
];

function Terms() {
  return (
    <Card id="terms" title="What the words mean">
      <dl className="grid gap-x-8 md:grid-cols-2">
        {TERMS.map(([term, meaning]) => (
          <div key={term} className="border-t border-row-line py-2.5">
            <dt className="font-[650] text-fg">{term}</dt>
            <dd className="text-[15.5px] leading-normal text-fg2">{meaning}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

const POSITION_CLASS: Record<string, string> = { GKP: "pos-gk", DEF: "pos-def", MID: "pos-mid", FWD: "pos-fwd" };

function Examples({ page }: Readonly<{ page: PointsPage }>) {
  if (page.examples.length === 0) return null;
  return (
    <Group id="examples" title={`Real examples from Gameweek ${page.gameweek}`}>
      <div className="grid gap-3.5 md:grid-cols-2 md:gap-[18px] xl:grid-cols-3">
        {page.examples.map((ex) => (
          <article key={ex.id} aria-labelledby={`example-${ex.id}`} className={`panel ${md.card} flex flex-col gap-3`}>
            <p className="text-sm font-[650] text-subtle">{ex.reason}</p>
            <div className={`flex items-center gap-3 ${POSITION_CLASS[ex.position] ?? ""}`}>
              <span className="shirt-tile">
                <Shirt club={ex.team} />
              </span>
              <h3 id={`example-${ex.id}`} className="min-w-0 leading-tight">
                <PlayerLink code={ex.code} name={ex.name} className="text-[19px] font-[750] tracking-[-0.02em] hover:underline" />
                <span className="block text-sm text-subtle">
                  {ex.team} · {ex.position}
                </span>
              </h3>
            </div>
            {ex.matches.map((m) => (
              <table key={m.fixture} className={md.lines}>
                <caption>{m.label}</caption>
                <thead className="sr-only">
                  <tr>
                    <th scope="col">Action</th>
                    <th scope="col">Points</th>
                  </tr>
                </thead>
                <tbody>
                  {m.lines.map((line, i) => (
                    <tr key={i}>
                      <th scope="row">{line.label}</th>
                      <td>
                        <Points value={line.points} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
            <p className="well mt-auto flex items-baseline justify-between px-3.5 py-2.5 font-[650]">
              <span>Total</span>
              <span className="text-[22px] font-[850] tracking-[-0.03em]">{ex.total} pts</span>
            </p>
          </article>
        ))}
      </div>
    </Group>
  );
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** FPL's rules in one table, and what the check found. */
function Rules({ rows, season, check }: Readonly<{ rows: ScoringRow[]; season: string; check: ScoringCheck }>) {
  return (
    <Card id="rules" title={`FPL's scoring rules, ${season.replace("-", "/")}`}>
      <ScoringTable rows={rows} season={season.replace("-", "/")} />
      <ul className={`mt-4 max-w-prose space-y-2 ${md.note}`}>
        <li>
          GKP is goalkeeper, DEF defender, MID midfielder and FWD forward. A dash means it isn&apos;t scored, or
          doesn&apos;t come up, in that position. FPL&apos;s guide doesn&apos;t say what a penalty saved by an outfield
          player in goal is worth.
        </li>
        <li>
          A player sent off still loses points for goals the team concedes afterwards, and the 3 points for a red card
          include any yellow in the same match. FPL&apos;s guide leaves these two out: they are what the points given in
          2026/27 show.
        </li>
        <li>
          Defensive contributions are clearances, blocks, interceptions and tackles, and for midfielders and forwards
          ball recoveries too.
        </li>
        <li>
          Source:{" "}
          <a href={SCORING_RULES_SOURCE.url} rel="noopener" className={PROSE_LINK_CLASS}>
            the Premier League&apos;s guide to FPL scoring
          </a>
          , in our words.
          {check.lines > 0 && check.misfits.length === 0 && (
            <>
              {" "}
              The points FPL gave in the latest gameweek with any all fit this table: see <a href="#evidence" className={PROSE_LINK_CLASS}>the check</a>.
            </>
          )}
        </li>
      </ul>
      {check.misfits.length > 0 && (
        <div className={`mt-4 max-w-prose text-base text-fg2`}>
          <p>
            <strong className="font-[650] text-fg">Some points don&apos;t fit this table.</strong> FPL may have changed
            a rule, or not finished its count:
          </p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {check.misfits.map((m) => (
              <li key={`${m.action}-${m.position}-${m.value}-${m.awarded}`}>
                {pointAction(m.action).unit(m.value)}, {POSITION_NAMES[m.position as PositionId]}: FPL gave {signed(m.awarded)}
                {m.expected !== undefined && <>, and the table says {signed(m.expected)}</>}.
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

export default function PointsPageRoute() {
  const snapshot = getSnapshot();
  const page = buildPointsPage(snapshot);
  const check = bonusCheck(snapshot.fixtures);
  const open = openQuestions(page.rows);
  const { season } = page;
  const siteSeason = seasonOf(snapshot);
  const official = scoringTable(siteSeason);
  const rulesCheck = checkScoringRules(snapshot);
  const sources = [
    page.gameweek !== null && page.liveLines > 0
      ? `FPL's points breakdown for every player in Gameweek ${page.gameweek} (${page.liveLines.toLocaleString("en-GB")} lines)`
      : null,
    season.rows > 0
      ? `${season.rows.toLocaleString("en-GB")} player appearances in this season's settled gameweeks`
      : null,
  ].filter(Boolean);

  return (
    <div className={md.stack}>
      <Band
        title="How FPL points work"
        lead={
          <>
            <p>
              What each action is worth in Fantasy Premier League (FPL), by position, and what the words on this site mean.
              Jump to <a href="#terms">the words</a>.
            </p>
            <p className="text-base">
              Data as of <time dateTime={snapshot.generatedAt}>{formatUpdatedAt(snapshot.generatedAt)}</time>.
            </p>
          </>
        }
        actions={
          <Link href={LIVE_PATHS.live} className="btn">
            See it live this gameweek
          </Link>
        }
      />

      {official && (
        <>
          <Rules rows={official} season={siteSeason} check={rulesCheck} />
          <Examples page={page} />
          <Terms />
        </>
      )}

      {!page.hasData ? (
        <NoData />
      ) : (
        <>
          <Card id="evidence" title={official ? "The check: what FPL's points show" : "Points by action and position"}>
            <p className="mb-3 max-w-prose text-[15.5px] text-fg2">
              {official ? (
                <>
                  This table doesn&apos;t use the rules above. It works them out again from the points FPL actually
                  awarded
                </>
              ) : (
                <>
                  FPL&apos;s rules for this season aren&apos;t on this page yet. Every number here is worked out from the
                  points FPL actually awarded
                </>
              )}
              {sources.length > 0 && <>, using {sources.join(" and ")}</>}. Where the data doesn&apos;t show a rule yet, it
              says so instead of guessing.
              {official && rulesCheck.lines > 0 && (
                <>
                  {" "}
                  <strong className="font-[650] text-fg">
                    {rulesCheck.agree.toLocaleString("en-GB")} of Gameweek {page.gameweek}&apos;s{" "}
                    {rulesCheck.lines.toLocaleString("en-GB")} lines
                  </strong>{" "}
                  give exactly the points in the rules above.
                </>
              )}
            </p>
            <PointsTable rows={page.rows} />
            <ul className={`mt-4 max-w-prose space-y-2 ${md.note}`}>
              <li>
                <strong className="text-fg">+1 per 3</strong> means 1 point for every 3 (so 7 saves earn 2);{" "}
                <strong className="text-fg">+2 from 10</strong> means 2 points once the count reaches 10. The small
                number is how many times FPL&apos;s data showed it.
              </li>
              <li>
                <strong className="text-fg">0</strong> means it was seen and earned nothing (a forward&apos;s clean
                sheet, say). <strong className="text-fg">Not seen</strong> means no player in that position has done
                it in the data yet, so there&apos;s no evidence of what it&apos;s worth;{" "}
                <strong className="text-fg">None yet</strong> means no one has reached the threshold yet. Hover over a
                cell for the evidence behind it.
              </li>
              <li>
                &ldquo;Inferred&rdquo; values come only from earlier matches: when every other part of a player&apos;s
                score is known, the rest of their total is what that action was worth.
              </li>
            </ul>
          </Card>

          <Card id="details" title={official ? "The check: details the data shows" : "Details the data shows"}>
            <div className="max-w-prose space-y-3 text-base leading-normal text-fg2">
              <p>
                <strong className="font-[650] text-fg">Clean sheets.</strong> {cleanSheetText(page.cleanSheetMinutes)}
              </p>
              <p>
                <strong className="font-[650] text-fg">Bonus.</strong> The three highest BPS scores in each match get
                3, 2 and 1 bonus points, with ties sharing the higher award
                {check.matches > 0 && (
                  <>
                    {" "}
                    (this rule gives exactly FPL&apos;s bonus in {check.agree} of the {check.matches} confirmed
                    matches so far)
                  </>
                )}
                . The{" "}
                <Link href={LIVE_PATHS.live} className={PROSE_LINK_CLASS}>
                  live page
                </Link>{" "}
                works it out for matches still being played.
              </p>
              {open.length > 0 && (
                <div>
                  <p>
                    <strong className="font-[650] text-fg">Not pinned down yet.</strong> For these, the data only
                    narrows the rule down:
                  </p>
                  <ul className="mt-1 list-disc space-y-1 pl-5">
                    {open.map((text) => (
                      <li key={text}>{text}</li>
                    ))}
                  </ul>
                </div>
              )}
              {season.checked > 0 && (
                <p>
                  <strong className="font-[650] text-fg">Checked.</strong> Applied to the{" "}
                  {season.checked.toLocaleString("en-GB")} appearances in settled gameweeks where every part of the
                  score can be valued, these rules add up to FPL&apos;s total in{" "}
                  {season.matched.toLocaleString("en-GB")}.
                  {season.matched < season.checked && (
                    <>
                      {" "}
                      The rest are most likely players substituted in stoppage time: FPL counts their minutes as 90,
                      so this check assumes they were on the pitch for every goal.
                    </>
                  )}{" "}
                  The other {(season.rows - season.checked).toLocaleString("en-GB")} can&apos;t be checked, mostly
                  because the data doesn&apos;t say how many goals a substitute&apos;s team conceded while they were on
                  the pitch.
                </p>
              )}
            </div>
          </Card>
        </>
      )}

      {!official && (
        <>
          <Examples page={page} />
          <Terms />
        </>
      )}

      <p className={`panel ${md.notice} mt-2`}>
        <span className="max-w-prose">
          FPL can change its scoring between seasons. The rules at the top are for one season, and are left out until
          they have been read again for the next. The check follows whatever this season&apos;s points show, so an action
          no one has done yet isn&apos;t in it.
        </span>
      </p>
    </div>
  );
}
