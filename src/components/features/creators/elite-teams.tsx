// The Elite teams page's panels: what the tracked managers own beside overall
// ownership, each manager's week, and creators' calls beside what they did.
// Server components with no hooks: they ship no client JavaScript.

import Link from "next/link";
import { cn } from "@/lib/utils";
import type { EliteTemplate, ManagerLine, ManagerWeekLine, OwnedPlayer, OwnershipShift, OwnershipShifts, SaidDidLine, SeasonLine, SquadPlayer, TemplatePlayer } from "@/lib/manager-pages";
import { Player, TD, TH } from "./creator-calls";

const TONE = { [-1]: "text-danger", 0: "text-subtle", 1: "text-brand" } as const;

/** A short list of players with their share here against overall ownership. */
export function GapList({ id, title, note, players }: { id: string; title: string; note: string; players: OwnedPlayer[] }) {
  return (
    <section aria-labelledby={id} className="panel min-w-0 flex-[1_1_300px] p-4 md:p-5">
      <h2 id={id} className="kicker">
        {title}
      </h2>
      <p className="mt-1.5 text-xs text-subtle">{note}</p>
      {players.length ? (
        <dl className="stats mt-3">
          {players.map((p) => (
            <div key={p.name + p.club}>
              <dt className="min-w-0 truncate">
                <Player player={p} className="text-fg" /> <span className="font-mono text-[11px] text-subtle">{p.club}</span>
              </dt>
              <dd className="flex-none whitespace-nowrap">
                {p.elite}% <span className="text-subtle">v {p.overall}%</span> <span className={TONE[p.gapSign]}>{p.gap}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-3 text-sm text-subtle">None this week.</p>
      )}
    </section>
  );
}

function ShiftList({ title, empty, players, of }: { title: string; empty: string; players: OwnershipShift[]; of: number }) {
  return (
    <div className="min-w-0 flex-[1_1_300px]">
      <h3 className="text-[13px] font-medium">{title}</h3>
      {players.length ? (
        <ul className="mt-2 flex flex-col">
          {players.map((p) => (
            <li key={p.name + p.club} className="border-t border-row-line py-1.5 text-[13px]">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate">
                  <Player player={p} /> <span className="font-mono text-[11px] text-subtle">{p.club}</span>
                </span>
                <span className="flex-none font-mono whitespace-nowrap tabular-nums">
                  <span className="text-subtle">
                    {p.before} of {of} <span aria-hidden="true">→</span>
                    <span className="sr-only">to</span>
                  </span>{" "}
                  <span className={p.after > p.before ? "text-brand" : "text-danger"}>
                    {p.after} of {of}
                  </span>
                </span>
              </div>
              {p.first && (
                <p className="mt-0.5 text-xs text-subtle">
                  First: {p.first.managers.map((m, i) => (
                    <span key={m.path}>
                      {i > 0 && ", "}
                      <Link href={m.path} prefetch={false} className="text-fg2 underline underline-offset-2 hover:decoration-2">
                        {m.name}
                      </Link>
                    </span>
                  ))}
                  {p.first.more > 0 && ` and ${p.first.more} more`} (GW{p.first.gameweek})
                </p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-subtle">{empty}</p>
      )}
    </div>
  );
}

/** The players these managers have moved to and from over the last few gameweeks, and who moved first. */
export function OwnershipShiftsPanel({ shifts }: { shifts: OwnershipShifts }) {
  return (
    <section aria-labelledby="shifts" className="panel p-4 md:p-5">
      <h2 id="shifts" className="kicker">
        Moving in and out · GW{shifts.from} to GW{shifts.to}
      </h2>
      <p className="mt-1.5 max-w-prose text-xs leading-normal text-subtle">
        How many of these managers own a player now against Gameweek {shifts.from}. &quot;First&quot; is who has held them
        longest without selling. A Free Hit team is handed back after a week, so it counts as the squad they held before it.
      </p>
      <div className="mt-3 flex flex-wrap gap-x-8 gap-y-4">
        <ShiftList title="Moving in" empty="Nobody is on the way in." players={shifts.rising} of={shifts.managers} />
        <ShiftList title="Moving out" empty="Nobody is on the way out." players={shifts.falling} of={shifts.managers} />
      </div>
    </section>
  );
}

/** Every player at least two of the managers own, with overall ownership beside it. */
export function OwnershipTable({ players, managers }: { players: OwnedPlayer[]; managers: number }) {
  return (
    <section aria-labelledby="ownership" className="panel p-4 md:p-5">
      <h2 id="ownership" className="kicker">
        Ownership among the {managers}
      </h2>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="font-mono text-[11px] text-subtle uppercase">
            <tr>
              <th scope="col" className={TH}>Player</th>
              <th scope="col" className={TH}>Club</th>
              <th scope="col" className={TH}>Pos</th>
              <th scope="col" className={TH}>Here</th>
              <th scope="col" className={TH}>Overall</th>
              <th scope="col" className={TH}>Gap</th>
              <th scope="col" className={TH}>Started</th>
              <th scope="col" className={TH}>Captain</th>
            </tr>
          </thead>
          <tbody>
            {players.map((p) => (
              <tr key={p.name + p.club} className="border-t border-row-line">
                <td className="py-1.5 pr-4 whitespace-nowrap">
                  <Player player={p} />
                </td>
                <td className={cn(TD, "text-subtle")}>{p.club}</td>
                <td className={cn(TD, "text-subtle")}>{p.position}</td>
                <td className={TD}>
                  {p.elite}% <span className="text-subtle">({p.count})</span>
                </td>
                <td className={TD}>{p.overall}%</td>
                <td className={cn(TD, TONE[p.gapSign])}>{p.gap}</td>
                <td className={TD}>{p.started}</td>
                <td className={TD}>{p.captained || <span className="text-subtle">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Names({ players }: { players: ManagerLine["in"] }) {
  return players.map((p, i) => (
    <span key={i}>
      {i > 0 && ", "}
      <Player player={p} />
    </span>
  ));
}

/** One row per manager, best overall rank first: their week, chip, captain and moves. */
export function ManagersTable({ lines }: { lines: ManagerLine[] }) {
  return (
    <section aria-labelledby="managers" className="panel p-4 md:p-5">
      <h2 id="managers" className="kicker">
        Each manager&apos;s week
      </h2>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="font-mono text-[11px] text-subtle uppercase">
            <tr>
              <th scope="col" className={TH}>Manager</th>
              <th scope="col" className={TH}>Rank</th>
              <th scope="col" className={TH}>Points</th>
              <th scope="col" className={TH}>Captain</th>
              <th scope="col" className={TH}>Out</th>
              <th scope="col" className={TH}>In</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.url} className="border-t border-row-line align-top">
                <td className="py-1.5 pr-4 whitespace-nowrap">
                  <Link href={line.path} prefetch={false} className="hover:underline">
                    {line.name}
                  </Link>
                  {line.chip && <span className="chip chip-brand ml-2">{line.chip}</span>}
                </td>
                <td className={TD}>{line.rank ?? <span className="text-subtle">—</span>}</td>
                <td className={TD}>
                  {line.points}
                  {line.hit > 0 && <span className="text-danger"> (−{line.hit})</span>}
                </td>
                <td className="py-1.5 pr-4 whitespace-nowrap">{line.captain ? <Player player={line.captain} /> : "—"}</td>
                <td className="py-1.5 pr-4">{line.out.length ? <Names players={line.out} /> : <span className="text-subtle">—</span>}</td>
                <td className="py-1.5">{line.in.length ? <Names players={line.in} /> : <span className="text-subtle">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Creators' podcast calls beside the team they fielded. */
export function SaidDidPanel({ lines, gameweek }: { lines: SaidDidLine[]; gameweek: number }) {
  return (
    <section aria-labelledby="said-did" className="panel p-4 md:p-5">
      <h2 id="said-did" className="kicker">
        Said and did · GW{gameweek}
      </h2>
      <p className="mt-1.5 max-w-prose text-xs leading-normal text-subtle">
        What creators said on their podcasts beside the team they fielded. Early thoughts often change before the
        deadline: that is what they are for.
      </p>
      <ul className="mt-3 flex flex-col">
        {lines.map((line) => (
          <li key={line.creator} className="border-t border-row-line py-2.5 text-[13px]">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium">{line.creator}</span>
              <span className={cn("chip", line.asSaid ? "chip-brand" : "chip-plain")}>{line.verdict}</span>
              {line.status === "provisional" && <span className="text-xs text-subtle">from early thoughts</span>}
            </div>
            <dl className="mt-1.5 flex flex-col gap-0.5 text-fg2">
              {line.made && (
                <div>
                  <dt className="inline text-subtle">Made as said: </dt>
                  <dd className="inline">{line.made}</dd>
                </div>
              )}
              {line.notMade && (
                <div>
                  <dt className="inline text-subtle">Said, not made: </dt>
                  <dd className="inline">{line.notMade}</dd>
                </div>
              )}
              {line.unannounced && (
                <div>
                  <dt className="inline text-subtle">Made, not said: </dt>
                  <dd className="inline">{line.unannounced}</dd>
                </div>
              )}
              {line.captain && (
                <div>
                  <dt className="inline text-subtle">Captain: </dt>
                  <dd className="inline">{line.captain}</dd>
                </div>
              )}
            </dl>
          </li>
        ))}
      </ul>
    </section>
  );
}

const DASH = <span className="text-subtle">—</span>;

/** Each manager's season so far against the game's average, with their record in earlier seasons. */
export function SeasonTable({ lines, trendWeeks }: { lines: SeasonLine[]; trendWeeks: number }) {
  return (
    <section aria-labelledby="season" className="panel p-4 md:p-5">
      <h2 id="season" className="kicker">
        The season so far
      </h2>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="font-mono text-[11px] text-subtle uppercase">
            <tr>
              <th scope="col" className={TH}>Manager</th>
              <th scope="col" className={TH}>Rank</th>
              <th scope="col" className={TH}>Last {trendWeeks} GWs</th>
              <th scope="col" className={TH}>Points</th>
              <th scope="col" className={TH}>vs average / GW</th>
              <th scope="col" className={TH}>GWs above</th>
              <th scope="col" className={TH}>Best GW</th>
              <th scope="col" className={TH}>Hits</th>
              <th scope="col" className={TH}>Chips played</th>
              <th scope="col" className={TH}>Before this season</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.url} className="border-t border-row-line">
                <td className="py-1.5 pr-4 whitespace-nowrap">
                  <Link href={line.path} prefetch={false} className="hover:underline">
                    {line.name}
                  </Link>
                </td>
                <td className={TD}>{line.rank ?? DASH}</td>
                <td className={cn(TD, TONE[line.rankGainSign])}>{line.rankGain ?? DASH}</td>
                <td className={TD}>{line.total}</td>
                <td className={cn(TD, TONE[line.perWeekSign])}>{line.perWeek}</td>
                <td className={TD}>{line.weeksAbove}</td>
                <td className={TD}>{line.best ?? DASH}</td>
                <td className={TD}>{line.hits ? <span className="text-danger">−{line.hits}</span> : DASH}</td>
                <td className="py-1.5 pr-4 whitespace-nowrap">{line.chips ?? DASH}</td>
                <td className="py-1.5 whitespace-nowrap text-subtle">{line.record ?? "first season"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 max-w-prose text-xs leading-normal text-subtle">
        &quot;Last {trendWeeks} GWs&quot; is places gained or lost in the overall rank. &quot;vs average&quot; is their
        gameweek score after hits against the game&apos;s average score, per gameweek. Chips: WC Wildcard, FH Free Hit, BB
        Bench Boost, TC Triple Captain, each with its gameweek.
      </p>
    </section>
  );
}

function TemplateCard({ player, of }: { player: TemplatePlayer; of: number }) {
  return (
    <li className="w-[6.5rem] rounded-lg border border-line bg-panel px-1.5 py-1.5 text-center sm:w-32">
      <Player player={player} className="block truncate text-[13px] font-medium" />
      <span className="block font-mono text-[11px] text-subtle">
        {player.club} · {player.count}/{of}
      </span>
      {player.captain && (
        <span className="chip chip-brand mt-1 px-1.5! py-0! text-[10px]!" title="Most captained">
          C<span className="sr-only">: most captained</span>
        </span>
      )}
    </li>
  );
}

/** The valid 15 these managers own most, as a pitch: the XI by line, then the bench. */
export function TemplatePitch({ template, managers }: { template: EliteTemplate; managers: number }) {
  return (
    <section aria-labelledby="template" className="panel p-4 md:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="template" className="kicker">
          Their template team
        </h2>
        <p className="font-mono text-xs text-subtle">
          {template.formation} · {template.cost} for the 15
        </p>
      </div>
      <p className="mt-1.5 max-w-prose text-xs leading-normal text-subtle">
        The valid squad (2 goalkeepers, 5 defenders, 5 midfielders, 3 forwards, at most 3 from a club) these managers
        own most between them, with how many of the {managers} have each player.
      </p>
      <div className="mt-3 flex flex-col gap-3 rounded-lg bg-nav-active px-2 py-4" role="group" aria-label={`Starting XI, ${template.formation}`}>
        {template.lines.map((line) => (
          <div key={line.label}>
            <h3 className="sr-only">{line.label}</h3>
            <ul className="flex flex-wrap justify-center gap-2 sm:gap-3">
              {line.players.map((p) => (
                <TemplateCard key={p.name + p.club} player={p} of={managers} />
              ))}
            </ul>
          </div>
        ))}
      </div>
      <h3 className="mt-3 text-center font-mono text-[11px] text-subtle uppercase">Bench</h3>
      <ol className="mt-2 flex flex-wrap justify-center gap-2 sm:gap-3">
        {template.bench.map((p) => (
          <TemplateCard key={p.name + p.club} player={p} of={managers} />
        ))}
      </ol>
    </section>
  );
}

function SquadCard({ player, of }: { player: SquadPlayer; of: number }) {
  return (
    <li className="w-[6.5rem] rounded-lg border border-line bg-panel px-1.5 py-1.5 text-center sm:w-32">
      <Player player={player} className="block truncate text-[13px] font-medium" />
      <span className="block font-mono text-[11px] text-subtle">
        {player.club} · {player.count}/{of}
      </span>
      {(player.captain || player.vice) && (
        <span className={cn("chip mt-1 px-1.5! py-0! text-[10px]!", player.captain ? "chip-brand" : "chip-plain")}>
          {player.captain ? "C" : "V"}
          <span className="sr-only">{player.captain ? ": captain" : ": vice-captain"}</span>
        </span>
      )}
    </li>
  );
}

/** One manager's team as they set it: the XI by line, then the bench. */
export function SquadPitch({ squad, bench, formation, managers }: { squad: { label: string; players: SquadPlayer[] }[]; bench: SquadPlayer[]; formation: string; managers: number }) {
  return (
    <section aria-labelledby="squad" className="panel p-4 md:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="squad" className="kicker">
          Their team
        </h2>
        <p className="font-mono text-xs text-subtle">{formation} · the small figure is how many of the {managers} own the player</p>
      </div>
      <div className="mt-3 flex flex-col gap-3 rounded-lg bg-nav-active px-2 py-4" role="group" aria-label={`Starting XI, ${formation}`}>
        {squad.map((line) => (
          <div key={line.label}>
            <h3 className="sr-only">{line.label}</h3>
            <ul className="flex flex-wrap justify-center gap-2 sm:gap-3">
              {line.players.map((p) => (
                <SquadCard key={p.name + p.club} player={p} of={managers} />
              ))}
            </ul>
          </div>
        ))}
      </div>
      <h3 className="mt-3 text-center font-mono text-[11px] text-subtle uppercase">Bench</h3>
      <ol className="mt-2 flex flex-wrap justify-center gap-2 sm:gap-3">
        {bench.map((p) => (
          <SquadCard key={p.name + p.club} player={p} of={managers} />
        ))}
      </ol>
    </section>
  );
}

/** One manager's season, newest gameweek first. */
export function WeeksTable({ weeks }: { weeks: ManagerWeekLine[] }) {
  return (
    <section aria-labelledby="weeks" className="panel min-w-0 flex-[2_1_420px] p-4 md:p-5">
      <h2 id="weeks" className="kicker">
        Gameweek by gameweek
      </h2>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="font-mono text-[11px] text-subtle uppercase">
            <tr>
              <th scope="col" className={TH}>GW</th>
              <th scope="col" className={TH}>Points</th>
              <th scope="col" className={TH}>vs average</th>
              <th scope="col" className={TH}>Overall rank</th>
              <th scope="col" className={TH}>Chip</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w.gameweek} className="border-t border-row-line">
                <td className={TD}>{w.gameweek}</td>
                <td className={TD}>
                  {w.points}
                  {w.hit > 0 && <span className="text-danger"> (−{w.hit})</span>}
                </td>
                <td className={cn(TD, TONE[w.diffSign])}>{w.diff ?? DASH}</td>
                <td className={TD}>{w.rank ?? DASH}</td>
                <td className={TD}>{w.chip ?? DASH}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
