import { JsonLd } from "@/components/common/json-ld";
import { pageBreadcrumb } from "@/lib/structured-data";
import type { Metadata } from "next";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { Strip } from "@/components/common/strip";
import { formatNumber } from "@/components/features/players/player-format";
import { BandFigures, EmptyState, HubNav, hubCss, Section, SubHeading } from "@/components/features/players-hub/hub-ui";
import { Band } from "@/components/layout/band";
import { ProjectionTable } from "@/components/features/projections/projection-table";
import { getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import { buildProjectionsPage, FIRST_TESTED_GAMEWEEK, type GradedRecord } from "@/lib/projection-pages";
import { PATHS } from "@/lib/site";
import css from "./projections.module.css";
import {
  BACKTEST,
  EXPECTED_STARTER,
  FIRST_PROJECTED_GAMEWEEK,
  FORM,
  GRADED,
  GRADED_LABELS,
  HORIZON_WEIGHTS,
  MODEL,
  PROJECTIONS_FILE_PATH,
  whyNoProjections,
  type Graded,
  type Interval,
  type NoProjectionsReason,
  type WalkForward,
} from "@/lib/stats/projections";

// The scorecard for the site's expected points: how they are made, how the
// model did on past seasons and on this one, what it says for the next
// gameweek, and the record of what it said before each deadline against what
// happened (src/lib/projection-pages.ts, docs/projections.md).

const METHOD_URL = "https://github.com/alihaidar2/fantasyplstats/blob/master/docs/projections.md";

export const metadata: Metadata = pageMetadata({
  title: "FPL expected points for every player, and their record",
  description:
    "Expected points and a start chance for every FPL player, how the model works, how accurate it has been and its graded record beside FPL's own numbers.",
  path: PATHS.projections,
});

const fixed = (value: number, digits: number) => value.toFixed(digits);
const signed = (value: number, digits: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(digits)}`;
/** "0.47 (0.43 to 0.51)"; just "0.47" when there is no interval to give (a single gameweek). */
const range = (i: Interval, digits: number) =>
  i.low === i.high ? fixed(i.value, digits) : `${fixed(i.value, digits)} (${fixed(i.low, digits)} to ${fixed(i.high, digits)})`;
const signedRange = (i: Interval, digits: number) =>
  i.low === i.high ? signed(i.value, digits) : `${signed(i.value, digits)} (${signed(i.low, digits)} to ${signed(i.high, digits)})`;
const points = (value: number | null) => (value === null ? "–" : String(value));

function Prose({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="max-w-prose space-y-2 text-[15px] leading-normal text-fg2">{children}</div>;
}

/** Names short enough to stay on one line beside five figures on a phone; the text over the table gives the full ones. */
const PHONE_LABELS: Partial<Record<Graded, string>> = { fpl: "FPL's own" };

interface PhoneGroup {
  gameweek: number;
  /** One row per forecast: its name, then a figure per column. */
  rows: { label: string; figures: string[] }[];
}

/**
 * The two test tables on a phone, where their seven or eight columns don't
 * fit: a block per gameweek with a short row per forecast, so nothing scrolls
 * sideways. From md the wide tables show instead; only one is ever displayed,
 * so a screen reader meets one too.
 */
function PhoneTable({ caption, columns, groups }: Readonly<{ caption: string; columns: { label: string; title: string }[]; groups: PhoneGroup[] }>) {
  return (
    <table className={css.phone}>
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Forecast</th>
          {columns.map((column) => (
            <th key={column.title} scope="col">
              <abbr title={column.title}>{column.label}</abbr>
            </th>
          ))}
        </tr>
      </thead>
      {groups.map((group) => (
        <tbody key={group.gameweek}>
          <tr>
            <th scope="rowgroup" colSpan={columns.length + 1}>
              Gameweek {group.gameweek}
            </th>
          </tr>
          {group.rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              {row.figures.map((figure, i) => (
                <td key={columns[i].title}>{figure}</td>
              ))}
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

const inPercent = (weight: number) => `${Math.round(weight * 100)}%`;

/** What the table's "Next 3" adds, or "Next 2" with two gameweeks left; with one left there is no such column. */
function laterGameweeks(weeks: number): string {
  if (weeks === 1) return "This is the season's last gameweek, so there is nothing further ahead to add.";
  const added =
    weeks === 2
      ? `the season's last gameweek, counted at ${inPercent(HORIZON_WEIGHTS[1])}`
      : `the two gameweeks after, counted at ${inPercent(HORIZON_WEIGHTS[1])} and ${inPercent(HORIZON_WEIGHTS[2])}`;
  return `"Next ${weeks}" adds ${added} because accuracy falls the further ahead a projection looks; no published figure looks beyond three.`;
}

/** This season's walk-forward test: one row per gameweek, then the whole run with intervals. */
function WalkForwardTable({ test }: Readonly<{ test: WalkForward }>) {
  const first = test.gameweeks[0].gameweek;
  const last = test.gameweeks[test.gameweeks.length - 1].gameweek;
  return (
    <>
      <PhoneTable
        caption="The model against form and the most-owned XI, gameweek by gameweek, each projected from what was known before its deadline."
        columns={[
          { label: "Rank corr.", title: "Rank correlation" },
          { label: "Avg miss", title: "Average miss" },
          { label: "Best XI", title: "Best XI, points" },
        ]}
        groups={test.gameweeks.map((week) => ({
          gameweek: week.gameweek,
          rows: [
            ...([["Model", MODEL], ["Form", FORM]] as const).map(([label, name]) => {
              const score = week.forecasts[name];
              return {
                label,
                figures: [fixed(score.spearman, 2), fixed(score.absoluteError / Math.max(1, score.players), 2), points(score.xiPoints)],
              };
            }),
            { label: "Most-owned XI", figures: ["–", "–", points(week.templateXi)] },
          ],
        }))}
      />
      <div className="scroll-x hidden md:block" tabIndex={0} role="group" aria-label="This season's test by gameweek">
        <table className={`tbl ${css.grid}`}>
          <caption className="sr-only">
            The model against form and the most-owned XI, gameweek by gameweek, each projected from what was known before its deadline.
          </caption>
          <thead>
            <tr>
              <th scope="col" rowSpan={2}>
                <abbr title="Gameweek">GW</abbr>
              </th>
              <th scope="col" rowSpan={2} className="num">
                Players
              </th>
              <th scope="colgroup" colSpan={2}>
                Rank correlation
              </th>
              <th scope="colgroup" colSpan={2}>
                Average miss
              </th>
              <th scope="colgroup" colSpan={3}>
                Best XI, points
              </th>
            </tr>
            <tr>
              <th scope="col" className="num">
                Model
              </th>
              <th scope="col" className="num">
                Form
              </th>
              <th scope="col" className="num">
                Model
              </th>
              <th scope="col" className="num">
                Form
              </th>
              <th scope="col" className="num">
                Model
              </th>
              <th scope="col" className="num">
                Form
              </th>
              <th scope="col" className="num">
                Most-owned
              </th>
            </tr>
          </thead>
          <tbody>
            {test.gameweeks.map((week) => {
              const model = week.forecasts[MODEL];
              const form = week.forecasts[FORM];
              return (
                <tr key={week.gameweek}>
                  <th scope="row">{week.gameweek}</th>
                  <td>{week.relevant}</td>
                  <td>{fixed(model.spearman, 2)}</td>
                  <td>{fixed(form.spearman, 2)}</td>
                  <td>{fixed(model.absoluteError / Math.max(1, model.players), 2)}</td>
                  <td>{fixed(form.absoluteError / Math.max(1, form.players), 2)}</td>
                  <td>{points(model.xiPoints)}</td>
                  <td>{points(form.xiPoints)}</td>
                  <td>{points(week.templateXi)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-6">
        <SubHeading>
          Gameweeks {first} to {last} together
        </SubHeading>
      </div>
      <dl className="stats max-w-prose">
        <div>
          <dt>Rank correlation: model</dt>
          <dd>{range(test.model.spearman, 2)}</dd>
        </div>
        <div>
          <dt>Rank correlation: form</dt>
          <dd>{range(test.form.spearman, 2)}</dd>
        </div>
        <div>
          <dt>Model minus form</dt>
          <dd>{signedRange(test.modelVsForm.spearman, 2)}</dd>
        </div>
        <div>
          <dt>Average miss, points: model</dt>
          <dd>{range(test.model.mae, 2)}</dd>
        </div>
        <div>
          <dt>Average miss, points: form</dt>
          <dd>{range(test.form.mae, 2)}</dd>
        </div>
        <div>
          <dt>Best XI, points a gameweek: model</dt>
          <dd>{range(test.model.xiPoints, 1)}</dd>
        </div>
        <div>
          <dt>Best XI: form</dt>
          <dd>{range(test.form.xiPoints, 1)}</dd>
        </div>
        <div>
          <dt>Most-owned XI</dt>
          <dd>{range(test.templateXi, 1)}</dd>
        </div>
        <div>
          <dt>Model&apos;s XI minus the most-owned XI</dt>
          <dd>{signedRange(test.modelVsTemplateXi, 1)}</dd>
        </div>
        <div>
          <dt>Model&apos;s XI minus form&apos;s XI</dt>
          <dd>{signedRange(test.modelVsForm.xiPoints, 1)}</dd>
        </div>
        <div>
          <dt>Start chance, Brier score (lower is better)</dt>
          <dd>
            {fixed(test.starts.model, 3)} against {fixed(test.starts.lastThree, 3)} for &quot;share of his last three started&quot;
          </dd>
        </div>
      </dl>
    </>
  );
}

/** How many graded gameweeks the site did better than a baseline in, on rank correlation. */
const ahead = (record: GradedRecord, other: Exclude<Graded, "model">) =>
  record.grades.filter((g) => g.forecasts.model.spearman > g.forecasts[other].spearman).length;

/** The published record: every graded gameweek, the site beside FPL's expected points and FPL form. */
function RecordTables({ record }: Readonly<{ record: GradedRecord }>) {
  const summary = record.summary!;
  const count = record.grades.length;
  return (
    <>
      <Prose>
        <p>
          {count === 1 ? "One gameweek has" : `${count} gameweeks have`} been graded. On rank correlation among expected starters this
          site did better than FPL&apos;s expected points in {ahead(record, "fpl")} of {count} and better than FPL form in{" "}
          {ahead(record, "form")} of {count}.
          {count < 10 && " That is too few gameweeks to say which is better: one gameweek's result is mostly luck."}
        </p>
      </Prose>
      <PhoneTable
        caption="Each graded gameweek: this site's expected points beside FPL's expected points and FPL form, all three as they stood before the deadline."
        columns={[
          { label: "Rank corr.", title: "Rank correlation" },
          { label: "Miss, starters", title: "Average miss, starters" },
          { label: "Miss, all", title: "Average miss, everyone" },
          { label: "Top 15", title: "Hits in the top 15, of 15" },
          { label: "Best XI", title: "Best XI, points" },
        ]}
        groups={[...record.grades].reverse().map((grade) => ({
          gameweek: grade.gameweek,
          rows: [
            ...GRADED.map((name) => {
              const score = grade.forecasts[name];
              return {
                label: PHONE_LABELS[name] ?? GRADED_LABELS[name],
                figures: [
                  fixed(score.spearman, 2),
                  fixed(score.absoluteError / Math.max(1, score.players), 2),
                  fixed(grade.maeAll[name], 2),
                  String(score.topFifteen),
                  points(score.xiPoints),
                ],
              };
            }),
            { label: "Most-owned", figures: ["–", "–", "–", "–", points(grade.templateXi)] },
          ],
        }))}
      />
      <div className="scroll-x mt-3 hidden md:block" tabIndex={0} role="group" aria-label="Graded gameweeks">
        <table className={`tbl ${css.record}`}>
          <caption className="sr-only">
            Each graded gameweek: this site&apos;s expected points beside FPL&apos;s expected points and FPL form, all three as they stood before the deadline.
          </caption>
          <thead>
            <tr>
              <th scope="col">GW</th>
              <th scope="col">Forecast</th>
              <th scope="col" className="num">
                Rank corr.
              </th>
              <th scope="col" className="num">
                Avg miss, starters
              </th>
              <th scope="col" className="num">
                Avg miss, everyone
              </th>
              <th scope="col" className="num">
                Top 15 hits
              </th>
              <th scope="col" className="num">
                Best XI
              </th>
            </tr>
          </thead>
          <tbody>
            {[...record.grades].reverse().flatMap((grade) => [
              ...GRADED.map((name) => {
                const score = grade.forecasts[name];
                return (
                  <tr key={`${grade.gameweek}-${name}`}>
                    <td>{name === "model" ? grade.gameweek : <span className="sr-only">{grade.gameweek}</span>}</td>
                    <th scope="row" className={name === "model" ? "as-cell font-[650]! text-fg!" : "as-cell text-fg2!"}>{GRADED_LABELS[name]}</th>
                    <td className="num">{fixed(score.spearman, 2)}</td>
                    <td className="num">{fixed(score.absoluteError / Math.max(1, score.players), 2)}</td>
                    <td className="num">{fixed(grade.maeAll[name], 2)}</td>
                    <td className="num">{score.topFifteen} of 15</td>
                    <td className="num">{points(score.xiPoints)}</td>
                  </tr>
                );
              }),
              <tr key={`${grade.gameweek}-template`}>
                <td>
                  <span className="sr-only">{grade.gameweek}</span>
                </td>
                <th scope="row" className="as-cell text-fg2!">
                  Most-owned XI
                </th>
                <td className="num text-subtle">–</td>
                <td className="num text-subtle">–</td>
                <td className="num text-subtle">–</td>
                <td className="num text-subtle">–</td>
                <td className="num">{points(grade.templateXi)}</td>
              </tr>,
            ])}
          </tbody>
        </table>
      </div>
      <div className="mt-6">
        <SubHeading>The record so far</SubHeading>
      </div>
      {count > 1 && <p className="mb-1.5 max-w-prose text-sm text-subtle">In brackets: 95% intervals from resampling the gameweeks.</p>}
      <dl className="stats max-w-prose">
        {GRADED.map((name) => (
          <div key={`rho-${name}`}>
            <dt>Rank correlation: {GRADED_LABELS[name]}</dt>
            <dd>{range(summary.forecasts[name].spearman, 2)}</dd>
          </div>
        ))}
        <div>
          <dt>This site minus FPL&apos;s expected points</dt>
          <dd>{signedRange(summary.versus.fpl.spearman, 2)}</dd>
        </div>
        <div>
          <dt>This site minus FPL form</dt>
          <dd>{signedRange(summary.versus.form.spearman, 2)}</dd>
        </div>
        {GRADED.map((name) => (
          <div key={`mae-${name}`}>
            <dt>Average miss, starters: {GRADED_LABELS[name]}</dt>
            <dd>{range(summary.forecasts[name].mae, 2)}</dd>
          </div>
        ))}
        {GRADED.map((name) => (
          <div key={`xi-${name}`}>
            <dt>Best XI, points a gameweek: {GRADED_LABELS[name]}</dt>
            <dd>{range(summary.forecasts[name].xiPoints, 1)}</dd>
          </div>
        ))}
        <div>
          <dt>Most-owned XI</dt>
          <dd>{range(summary.templateXi, 1)}</dd>
        </div>
        <div>
          <dt>This site&apos;s XI minus the most-owned XI</dt>
          <dd>{signedRange(summary.xiVersusTemplate, 1)}</dd>
        </div>
        <div>
          <dt>Start chance, Brier score (lower is better)</dt>
          <dd>
            {fixed(summary.starts.model, 3)} against {fixed(summary.starts.lastThree, 3)} for &quot;share of his last three started&quot;
          </dd>
        </div>
      </dl>
    </>
  );
}

const NO_PROJECTIONS: Record<NoProjectionsReason, string> = {
  over: "FPL names no next gameweek, so there is nothing to project. Projections return next season.",
  constants:
    "Expected points are waiting for this season's check. The model was fitted to earlier seasons and FPL can change its scoring in the summer, so nothing is shown until its numbers have been checked against the new rules.",
  early: `Expected points start at Gameweek ${FIRST_PROJECTED_GAMEWEEK}. Until every club has played a few matches there is too little to go on, and a figure would only be the average for a player's position and price.`,
};

export default function ProjectionsPage() {
  const snapshot = getSnapshot();
  const { projections, rows, test, record } = buildProjectionsPage(snapshot);
  const explained = Math.round(BACKTEST.model.explained.value * 100);
  const top = rows.slice(0, 3);

  return (
    <div className={`${hubCss.hub} gap-(--stack-gap) [--stack-gap:12px] md:[--stack-gap:18px]`}>
      <JsonLd data={pageBreadcrumb(PATHS.projections)} />
      <Band
        overlap
        long
        title="Expected points: how they are made and how they have done"
        lead={
          <p>
            An expected-points figure and a start chance for every player, worked out from FPL&apos;s public data before each
            deadline. They are estimates, and this page shows how good they have been.{" "}
            <strong className="font-bold">Most of a gameweek&apos;s score is luck:</strong> over {BACKTEST.gameweeks} past
            gameweeks the model explained about {explained}% of the difference between players&apos; scores, and no model on this
            data can explain much more.
          </p>
        }
        aside={
          projections && top.length > 0 ? (
            <BandFigures
              label={`Highest expected points in Gameweek ${projections.gameweek}`}
              caption={`Highest expected points in Gameweek ${projections.gameweek}`}
              figures={top.map((row) => ({
                label: row.name,
                value: formatNumber(row.points, 1),
                note: `${row.team} · ${row.position}`,
                href: "#next-gameweek",
              }))}
            />
          ) : undefined
        }
      />

      {/* The four headline figures of the backtest: the page's main thing, straddling the band's lower edge. */}
      <Strip
        label={`The model over ${BACKTEST.gameweeks} past gameweeks`}
        className={css.headline}
        figures={[
          {
            label: "Ranking players",
            value: fixed(BACKTEST.model.spearman.value, 2),
            note: `Rank correlation with real points over ${BACKTEST.gameweeks} gameweeks; picking on form scored ${fixed(BACKTEST.form.spearman.value, 2)}. 1 is perfect, 0 is random.`,
          },
          {
            label: "Score explained",
            value: `${explained}%`,
            note: `Of the variation in points. Form explained ${Math.round(BACKTEST.form.explained.value * 100)}%. The rest is luck and things FPL's data doesn't show.`,
          },
          {
            label: "Average miss",
            value: `${fixed(BACKTEST.model.mae.value, 1)} pts`,
            note: `Per player per gameweek, against ${fixed(BACKTEST.form.mae.value, 1)} for form.`,
          },
          {
            label: "Best XI test",
            value: `${signed(BACKTEST.xiVersusTemplate.value, 1)} pts`,
            note: `A gameweek against the most-owned XI (${fixed(BACKTEST.xiVersusTemplate.low, 1)} to ${fixed(BACKTEST.xiVersusTemplate.high, 1)}), picking a new XI every week.`,
          },
        ]}
      />

      <HubNav current={PATHS.projections} />

      <Section
        id="next-gameweek"
        title={projections ? `Gameweek ${projections.gameweek}: the ${rows.length} highest expected points` : "Next gameweek"}
        note={projections && `Data from ${snapshot.generatedAt.slice(0, 10)}`}
        description={
          projections ? (
            <>
              Start chance is the chance a player starts his club&apos;s match in Gameweek {projections.gameweek}, or each of them in a double. Expected points are what he would average if
              the gameweek were played many times; any one gameweek will land well above or below. {laterGameweeks(projections.gameweeks.length)} A player
              FPL has flagged is scaled by FPL&apos;s chance of playing. Every player&apos;s figures are in{" "}
              <a href={PROJECTIONS_FILE_PATH} className={PROSE_LINK_CLASS}>
                projections.json
              </a>
              .
            </>
          ) : undefined
        }
      >
        {projections && rows.length ? (
          <ProjectionTable rows={rows} gameweek={projections.gameweek} weeks={projections.gameweeks.length} />
        ) : (
          <p className="max-w-prose text-[15px] text-fg2">
            {NO_PROJECTIONS[whyNoProjections(snapshot) ?? "over"]}
          </p>
        )}
      </Section>

      <Section
        id="record"
        title="The record: what this site said, graded"
        description={
          <>
            The honest test. Minutes before each deadline the site&apos;s projections are saved beside FPL&apos;s own expected
            points and FPL&apos;s form figure for every player, and nothing is changed afterwards. Once FPL confirms the
            gameweek&apos;s points, all three are graded the same way here, good weeks and bad. &quot;Starters&quot; are the players
            this site gave a start chance of {Math.round(EXPECTED_STARTER * 100)}% or more.
          </>
        }
      >
        {record.summary ? (
          <RecordTables record={record} />
        ) : (
          <EmptyState title="No gameweek has been graded yet this season.">
            <p>
              {record.waiting.length
                ? `The projections for Gameweek ${record.waiting.join(" and ")} were saved before the deadline. The grade appears here once FPL has confirmed that gameweek's points.`
                : "The projections are saved before each deadline. The first gameweek saved is graded here once it has been played and FPL has confirmed its points."}{" "}
              Until then the two tests below are the evidence, and both were run after the fact.
            </p>
          </EmptyState>
        )}
      </Section>

      <Section
        id="this-season"
        title="This season, tested after the fact"
        description={
          <>
            Each gameweek from {FIRST_TESTED_GAMEWEEK} on, projected again using only the matches played before its deadline,
            then compared with what happened. No injury news is used, because FPL keeps no history of it. Figures are for
            players owned by at least 1% of managers or who started one of their club&apos;s last three matches. The ranges are
            95% intervals; with this few gameweeks they are wide.
          </>
        }
      >
        {test ? (
          <WalkForwardTable test={test} />
        ) : (
          <p className="max-w-prose text-[15px] text-fg2">
            This test starts at Gameweek {FIRST_TESTED_GAMEWEEK}, when every club has played enough matches to be rated. No gameweek
            from then on has been played and confirmed yet.
          </p>
        )}
      </Section>

      <Section id="backtest" title={`The backtest: ${BACKTEST.gameweeks} gameweeks`}>
        <Prose>
          <p>
            The model was tested on {BACKTEST.seasons}: {BACKTEST.gameweeks} gameweeks and{" "}
            {BACKTEST.playerGameweeks.toLocaleString("en-GB")} player-gameweeks, each projected from earlier matches only. Its
            start chances were rebuilt in December 2026, and the new version had to beat the old one on the last two of those
            seasons, kept back for that test, before it replaced it.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              It ranked players at a correlation of {range(BACKTEST.model.spearman, 2)} with their real points, against{" "}
              {range(BACKTEST.form.spearman, 2)} for form.
            </li>
            <li>
              A best XI picked from it each week scored {fixed(BACKTEST.model.xiPoints.value, 1)} points a gameweek, against{" "}
              {fixed(BACKTEST.templateXi.value, 1)} for the most-owned XI and {fixed(BACKTEST.form.xiPoints.value, 1)} for an XI
              picked on form. That test picks a fresh XI every week with no transfer limit, bench or chips, so it compares
              forecasts; it is not a season anyone could play.
            </li>
            <li>
              Its start chances were well calibrated: a Brier score of {fixed(BACKTEST.starts.model, 3)}, against{" "}
              {fixed(BACKTEST.starts.lastThree, 3)} for &quot;share of his last three started&quot;.
            </li>
            <li>
              Knowing who will play is most of what is missing. Told the real minutes in advance, the same model&apos;s rank
              correlation rises to {fixed(BACKTEST.knownMinutes.spearman, 2)}, and it still explains only{" "}
              {Math.round(BACKTEST.knownMinutes.explained * 100)}% of the variation in points.
            </li>
            <li>It found no reliable way to choose a captain better than captaining the most-owned player, so this site makes no captaincy claim.</li>
          </ul>
          <p>
            The backtest&apos;s model saw every player&apos;s matches back to 2022/23. The site&apos;s sees this season only, which
            makes it weaker in the first weeks of a season; the section above is the site&apos;s own version.
          </p>
        </Prose>
      </Section>

      <Section id="method" title="How they are made">
        <Prose>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <strong className="font-[650] text-fg">Will he play?</strong> A start chance and expected minutes from 35 things:
              whether he started and how long he played in his club&apos;s recent matches and over the season, how long since
              he last started or appeared, his ownership and price changes, and how many managers are buying or selling him
              this week. A set of small decision trees, fitted on four seasons of matches, turns those into the forecast.
            </li>
            <li>
              <strong className="font-[650] text-fg">What will his team do?</strong> Every club gets an attack and a defence
              rating from this season&apos;s results and expected goals, with home advantage. That gives the goals a team is
              expected to score and concede in each fixture, and its chance of a clean sheet.
            </li>
            <li>
              <strong className="font-[650] text-fg">What is his share?</strong> His share of his team&apos;s expected goals and
              assists while he is on the pitch, and his usual rate of bonus points, saves, cards and defensive contributions,
              each pulled towards the average for his position and price until he has played enough to be judged.
            </li>
            <li>
              <strong className="font-[650] text-fg">FPL&apos;s scoring rules.</strong> Appearance points, goals, assists, clean
              sheets, goals conceded, saves, bonus, cards and defensive contributions, by position. A double gameweek is the sum
              of its two matches; a blank is zero.
            </li>
          </ol>
          <p>
            What it can&apos;t see: team news, press conferences and predicted line-ups, beyond FPL&apos;s own flags; a new
            signing&apos;s record at his old club; penalty takers changing. It doesn&apos;t use machine learning: in the backtest a
            boosted model added almost nothing over these rules.
          </p>
          <p>
            <a href={METHOD_URL} className={PROSE_LINK_CLASS}>
              The full method, every constant and its source, and the grading rules
            </a>
            .
          </p>
        </Prose>
      </Section>
    </div>
  );
}
