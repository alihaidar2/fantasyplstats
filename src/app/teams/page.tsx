import type { Metadata } from "next";
import Link from "next/link";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { Shirt } from "@/components/common/shirt";
import { Card, Club, Message, md } from "@/components/features/matches/md";
import LeagueTable from "@/components/features/teams/league-table";
import { getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import { PATHS } from "@/lib/site";
import { buildLeagueTable, TEAMS_PATH, type TableRow } from "@/lib/stats/teams";
import { Band } from "@/components/layout/band";

export const metadata: Metadata = pageMetadata({
  title: "Premier League table and FPL team stats",
  description:
    "The Premier League table rebuilt from every result, with form, clean sheets and expected goals conceded for Fantasy Premier League managers. Click a club for its results, fixtures and top FPL players.",
  path: TEAMS_PATH,
});

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Points from a form guide: 3 for a win, 1 for a draw. */
const formPoints = (row: TableRow) => row.form.reduce((sum, o) => sum + (o === "W" ? 3 : o === "D" ? 1 : 0), 0);

/** The first row with the highest value; rows come in table order, so a tie goes to the higher club. */
const best = (rows: readonly TableRow[], value: (row: TableRow) => number) =>
  rows.reduce((top, row) => (value(row) > value(top) ? row : top), rows[0]);

/** The band's "one main thing": who leads, who is in form and who keeps clean sheets. */
function Leaders({ rows }: Readonly<{ rows: readonly TableRow[] }>) {
  const form = best(rows, formPoints);
  const sheets = best(rows, (r) => r.cleanSheets);
  const tiles: [string, TableRow, string, string][] = [
    ["Top of the table", rows[0], String(rows[0].points), "points"],
    ["In form", form, String(formPoints(form)), `of ${form.form.length * 3} points`],
    ["Most clean sheets", sheets, String(sheets.cleanSheets), `in ${plural(sheets.played, "game", "games")}`],
  ];
  return (
    <ul className="grid gap-2.5">
      {tiles.map(([label, row, figure, unit]) => (
        <li key={label} className={`${md.turf} flex items-center gap-3.5`}>
          <Shirt club={row.club.shortName} size={40} />
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] opacity-85">{label}</span>
            <a href={row.club.path} className="block truncate text-[19px] font-[750] tracking-[-0.02em]">
              {row.club.name}
            </a>
          </span>
          <span className="text-right text-[15px] leading-tight">
            <b className="block text-[26px] font-[850] tracking-[-0.04em]">{figure}</b>
            {unit}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function TeamsPage() {
  const table = buildLeagueTable(getSnapshot());
  const started = table.results > 0;

  const notes: string[] = [];
  if (table.provisional > 0) {
    notes.push(
      `Includes ${plural(table.provisional, "result", "results")} at full time that FPL hasn't confirmed yet.`,
    );
  }
  if (table.inProgress > 0) {
    notes.push(
      table.inProgress === 1
        ? "1 match was in progress at the last update and isn't counted yet."
        : `${table.inProgress} matches were in progress at the last update and aren't counted yet.`,
    );
  }

  return (
    <div className={md.stack}>
      <Band
        title="Premier League table"
        lead="Built from every Premier League result in FPL's data, with clean sheets and expected goals conceded (xGC) alongside. Select a club for its results, fixtures and top FPL players."
        aside={started ? <Leaders rows={table.rows} /> : undefined}
      />

      {started ? (
        <>
          {notes.length > 0 && <p className={`panel ${md.notice}`}>{notes.join(" ")}</p>}

          <div className={`panel ${md.card}`}>
            <LeagueTable rows={table.rows} />
          </div>

          <Card id="how-it-works" title="How the table works">
            <div className="max-w-prose space-y-3 text-base leading-normal text-fg2">
              <p>
                Clubs are ordered by points, then goal difference, then goals scored, as in the Premier League&apos;s
                rules. During the season, clubs level on all three share a position (shown as &ldquo;4=&rdquo;) and
                are listed alphabetically. Once every club has played 38 games, clubs still level are separated by
                points and then away goals in the games between them; a play-off, the last tie-breaker, isn&apos;t
                something this site can predict.
              </p>
              <p>
                <strong className="font-[650] text-fg">Clean sheets</strong> are games in which the club conceded
                nothing. <strong className="font-[650] text-fg">xGC</strong> is the expected goals conceded by the
                club&apos;s goalkeepers added together: FPL counts xGC only while a player is on the pitch, and
                exactly one keeper is on it at a time. It is shown only when the keepers&apos; goals conceded match
                the club&apos;s goals against (it isn&apos;t when an outfield player has gone in goal, a keeper has
                moved between Premier League clubs this season, or the club is mid-match).{" "}
                <strong className="font-[650] text-fg">GA−xGC</strong> below zero means the club has conceded fewer
                goals than its chances against suggest.
              </p>
            </div>
          </Card>
        </>
      ) : (
        <Message title="The season hasn't kicked off yet.">
          <p>
            The table will fill in as results come in. Until then, here are the clubs, or plan ahead with the{" "}
            <Link href={PATHS.fixtures} className={PROSE_LINK_CLASS}>
              fixture difficulty matrix
            </Link>
            .
          </p>
          <ul className="mt-4 grid grid-cols-2 gap-x-4 text-fg sm:grid-cols-3">
            {table.rows.map(({ club }) => (
              <li key={club.id} className="flex min-h-11 items-center">
                <Club code={club.shortName} name={club.name} href={club.path} size={26} />
              </li>
            ))}
          </ul>
        </Message>
      )}
    </div>
  );
}
