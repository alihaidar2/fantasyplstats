// The home page's panels in the dashboard design: the gameweek's header row
// and KPI tiles, the AI recap, chips played, easiest fixtures, price moves and
// transfers in. Server components with no hooks: they ship no client
// JavaScript. Links to big pages are IntentLinks, so opening the home page
// doesn't download them all.

import Link from "next/link";
import { IntentLink } from "@/components/common/intent-link";
import { formatNumber, formatPrice } from "@/components/features/players/player-format";
import type { EasyRun, HomeGameweek, HomeKpi, HomeRecap, PriceMove, ThisWeek, TransferTarget } from "@/lib/home";
import type { EliteMoves } from "@/lib/manager-pages";
import { PATHS } from "@/lib/site";
import { cn } from "@/lib/utils";

/** "+0.1" / "−0.1": the change in £m, with a real minus sign. */
const priceChange = (millions: number) => `${millions > 0 ? "+" : "−"}${formatNumber(Math.abs(millions), 1)}`;

function PlayerLink({ player, className }: { player: { name: string; path: string }; className?: string }) {
  return (
    <Link href={player.path} prefetch={false} className={cn("hover:underline", className)}>
      {player.name}
    </Link>
  );
}

/** "Gameweek 14 [settled]" and the next deadline; the site's intro before the season starts. */
export function HomeHeader({ gameweek, deadline }: { gameweek: HomeGameweek | null; deadline: ThisWeek["deadline"] }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      {gameweek ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-[22px] font-bold tracking-[-0.01em] md:text-2xl">
            <span className="sr-only">FPL Stats: </span>Gameweek {gameweek.gameweek}
          </h1>
          <span className="pill">{gameweek.stateLabel}</span>
          <Link href={gameweek.path} prefetch={false} className="more">
            Results and team of the week →
          </Link>
        </div>
      ) : (
        <div>
          <h1 className="text-[22px] font-bold md:text-2xl">Fantasy Premier League fixtures and player stats</h1>
          <p className="mt-1 text-sm text-subtle">
            The next deadline, the easiest runs of fixtures and this week&apos;s price and transfer moves.
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 max-md:w-full">
        {/* Phones show the deadline in the top bar. */}
        <p className={cn("font-mono text-[13px] text-subtle", gameweek && "max-md:hidden")}>
          {deadline ? (
            <>
              next deadline{" "}
              <time dateTime={deadline.time} className="font-bold text-gold">
                GW{deadline.gameweek} · {deadline.label}
              </time>
            </>
          ) : (
            "No upcoming deadline: the season is over."
          )}
        </p>
        {deadline && (
          <IntentLink href={PATHS.briefing} className="btn btn-brand max-md:w-full">
            Gameweek {deadline.gameweek} briefing →
          </IntentLink>
        )}
      </div>
    </div>
  );
}

function Kpi({ kpi }: { kpi: HomeKpi }) {
  const nameIsValue = kpi.player && !kpi.note;
  return (
    <div className="kpi">
      <dt>{kpi.label}</dt>
      <dd className={cn(nameIsValue && "truncate")}>{nameIsValue ? <PlayerLink player={kpi.player!} /> : kpi.value}</dd>
      {kpi.note && <dd>{kpi.player ? <PlayerLink player={kpi.player} /> : kpi.note}</dd>}
    </div>
  );
}

/** FPL's numbers for the gameweek as tiles: two columns on phones, as many as fit from md up. */
export function KpiTiles({ gameweek }: { gameweek: HomeGameweek }) {
  if (!gameweek.kpis.length) return null;
  return (
    <section aria-labelledby="gw-numbers">
      <h2 id="gw-numbers" className="sr-only">
        Gameweek {gameweek.gameweek} in numbers
      </h2>
      <dl className="grid grid-cols-2 gap-2 md:grid-cols-[repeat(auto-fit,minmax(150px,1fr))] md:gap-2.5">
        {gameweek.kpis.map((k) => (
          <Kpi key={k.label} kpi={k} />
        ))}
      </dl>
    </section>
  );
}

/** The latest recap: headline, its figures, one short line per story, and links to it and the archive. */
export function RecapPanel({ latest }: { latest: HomeRecap }) {
  const { recap, figures, lines } = latest;
  return (
    <section aria-labelledby="latest-recap" className="panel min-w-0 flex-[2_1_440px] p-4 md:p-5">
      <div className="flex items-baseline justify-between gap-2">
        <p className="kicker text-brand!">
          AI recap · {latest.seasonLabel} GW{recap.gameweek}
        </p>
        <IntentLink href={recap.path} className="more max-md:hidden">
          Read it →
        </IntentLink>
      </div>
      <h2 id="latest-recap" className="mt-1.5 mb-2.5 text-[19px] leading-tight font-bold tracking-[-0.01em] md:mt-2 md:mb-3.5 md:text-2xl">
        <IntentLink href={recap.path} className="hover:underline">
          {recap.headline}
        </IntentLink>
      </h2>
      {figures.length > 0 && <p className="mb-3 font-mono text-xs text-subtle">{figures.join(" · ")}</p>}
      <dl className="flex flex-col gap-2.5">
        {lines.map((line, i) => (
          <div key={i} className="gap-3 sm:flex sm:items-baseline">
            {line.label && <dt className="font-mono text-xs text-subtle sm:w-36 sm:flex-none">{line.label}</dt>}
            <dd className="text-sm leading-normal text-fg2">{line.text}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
        <IntentLink href={recap.path} className="btn btn-brand w-full md:hidden">
          Read the recap
        </IntentLink>
        <IntentLink href={PATHS.recaps} className="more">
          All recaps
        </IntentLink>
      </div>
    </section>
  );
}

/** How many managers played each chip, as bars against the most played. */
export function ChipsPanel({ gameweek }: { gameweek: HomeGameweek }) {
  const max = Math.max(1, ...gameweek.chips.map((c) => c.played));
  return (
    <section aria-labelledby="chips" className="panel min-w-0 flex-[1_1_260px] p-4 md:p-5">
      <h2 id="chips" className="kicker">
        Chips played · GW{gameweek.gameweek}
      </h2>
      {gameweek.chips.length ? (
        <ul className="mt-3.5 flex flex-col gap-3">
          {gameweek.chips.map((c) => (
            <li key={c.chip}>
              <div className="flex justify-between gap-2 text-[13px]">
                <span>{c.label}</span>
                <span className="font-mono text-fg2 tabular-nums">{formatNumber(c.played)}</span>
              </div>
              <span aria-hidden className="bar mt-1.5">
                <span style={{ width: `${Math.max(1, (c.played / max) * 100)}%` }} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-subtle">No chips played.</p>
      )}
    </section>
  );
}

/** The colour of a difficulty from 1 to 5. */
export const difficultyClass = (d: number) => (d <= 2 ? "fdr-2" : d === 3 ? "fdr-3" : "fdr-4");

/** One gameweek's fixtures as difficulty chips; `muted` leaves the colour out (the Fixture swings page, outside a run). */
export function FixtureCell({ week, muted }: { week: EasyRun["weeks"][number]; muted?: boolean }) {
  const cell = "block rounded py-1.5 text-[9px] leading-tight md:py-[7px] md:text-[11px]";
  if (!week.length) {
    return (
      <span className={cn(cell, "border border-dashed border-line text-subtle")}>
        <span aria-hidden>—</span>
        <span className="sr-only">no match</span>
      </span>
    );
  }
  return (
    <span className="flex flex-col gap-0.5">
      {week.map((f, i) => (
        <span key={i} className={cn(cell, muted ? "text-subtle" : difficultyClass(f.difficulty))} title={`Difficulty ${f.difficulty}`}>
          {f.opponent}
          <span aria-hidden className="max-md:block md:ml-1">
            {f.home ? "H" : "A"}
          </span>
          <span className="sr-only">
            {f.home ? " home" : " away"}, difficulty {f.difficulty}
          </span>
        </span>
      ))}
    </span>
  );
}

/** The key to the chips' three colours. */
export function DifficultyKey() {
  return (
    <>
      <Swatch className="fdr-2">1–2 easy</Swatch>
      <Swatch className="fdr-3">3 medium</Swatch>
      <Swatch className="fdr-4">4–5 hard</Swatch>
    </>
  );
}

function Swatch({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn("inline-block size-2.5 rounded-sm", className)} />
      {children}
    </span>
  );
}

/** The teams with the easiest runs, a coloured cell per gameweek, and their average difficulty. */
export function FixturesPanel({ data }: { data: ThisWeek }) {
  const range = data.fixtureRange;
  const gameweeks = range ? Array.from({ length: range[1] - range[0] + 1 }, (_, i) => range[0] + i) : [];
  const rangeLabel = range ? (range[0] === range[1] ? `GW${range[0]}` : `GW${range[0]}–${range[1]}`) : null;
  return (
    <section aria-labelledby="easy-fixtures" className="panel min-w-0 flex-[2_1_440px] p-4 md:p-5">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 id="easy-fixtures" className="kicker">
          Easiest fixtures{rangeLabel && ` · ${rangeLabel}`}
        </h2>
        <IntentLink href={PATHS.fixtures} className="more">
          Matrix →
        </IntentLink>
      </div>
      {data.easiestFixtures.length && range ? (
        <>
          <table className="w-full table-fixed border-separate border-spacing-[3px] text-center font-mono md:border-spacing-1">
            <caption className="sr-only">
              The easiest runs of fixtures, {rangeLabel}, by average FPL difficulty (lower is easier)
            </caption>
            <thead className="text-[10px] text-subtle">
              <tr>
                <th scope="col" className="w-[34px] font-normal md:w-11">
                  <span className="sr-only">Club</span>
                </th>
                {gameweeks.map((gw) => (
                  <th key={gw} scope="col" className="font-normal">
                    <span className="sr-only">Gameweek </span>
                    <span aria-hidden>GW</span>
                    {gw}
                  </th>
                ))}
                <th scope="col" className="w-7 font-normal md:w-10">
                  <abbr title="Average difficulty" className="no-underline">
                    avg
                  </abbr>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.easiestFixtures.map((t) => (
                <tr key={t.team}>
                  <th scope="row" className="text-left text-xs font-bold md:text-[13px]">
                    <abbr title={t.name} className="no-underline">
                      {t.team}
                    </abbr>
                  </th>
                  {t.weeks.map((week, i) => (
                    <td key={i} className="p-0 align-middle">
                      <FixtureCell week={week} />
                    </td>
                  ))}
                  <td className="text-right text-xs font-bold text-brand md:text-[13px]">{t.average.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-3.5 gap-y-2">
            <p className="flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-subtle">
              <DifficultyKey />
            </p>
            <IntentLink href={PATHS.swings} className="more">
              Fixture swings →
            </IntentLink>
          </div>
        </>
      ) : (
        <p className="text-sm text-subtle">No fixtures left this season.</p>
      )}
    </section>
  );
}

const since = (data: Pick<ThisWeek, "sinceGameweek">) => (data.sinceGameweek ? `since GW${data.sinceGameweek} deadline` : "since the last deadline");

function PriceRows({ moves, label }: { moves: PriceMove[]; label: string }) {
  if (!moves.length) return null;
  return (
    <>
      <h3 className="sr-only">{label}</h3>
      <ul>
        {moves.map((m) => (
          <li key={m.id} className="flex justify-between gap-2 border-t border-row-line py-1.5 text-sm md:text-[13px]">
            <span className="min-w-0 truncate">
              <PlayerLink player={m} /> <span className="text-subtle">{m.team}</span>
            </span>
            <span className="shrink-0 font-mono tabular-nums">
              {formatPrice(m.price)} <span className={m.change > 0 ? "text-brand" : "text-danger"}>{priceChange(m.change)}</span>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Price risers, then fallers, since the last deadline. */
export function PricesPanel({ data }: { data: Pick<ThisWeek, "sinceGameweek" | "risers" | "fallers"> }) {
  return (
    <section aria-labelledby="price-moves" className="panel flex min-w-0 flex-[1_1_260px] flex-col p-4 md:p-5">
      <h2 id="price-moves" className="kicker">
        Prices {since(data)}
      </h2>
      <div className="mt-2.5 flex-1">
        {data.risers.length || data.fallers.length ? (
          <>
            <PriceRows moves={data.risers} label="Risers" />
            <PriceRows moves={data.fallers} label="Fallers" />
          </>
        ) : (
          <p className="text-sm text-subtle">No price changes yet.</p>
        )}
      </div>
      <IntentLink href={PATHS.prices} className="more mt-3">
        All price changes →
      </IntentLink>
    </section>
  );
}

/** The most transferred-in players, as bars against the top one. */
export function TransfersPanel({ players, data }: { players: TransferTarget[]; data: ThisWeek }) {
  const max = Math.max(1, ...players.map((p) => p.transfersIn));
  return (
    <section aria-labelledby="transfers-in" className="panel flex min-w-0 flex-[1_1_260px] flex-col p-4 md:p-5">
      <h2 id="transfers-in" className="kicker">
        Transfers in {since(data).replace(" deadline", "")}
      </h2>
      <div className="mt-3 flex-1">
        {players.length ? (
          <ol className="flex flex-col gap-2.5">
            {players.map((p) => (
              <li key={p.id}>
                <div className="flex justify-between gap-2 text-sm md:text-[13px]">
                  <span className="min-w-0 truncate">
                    <PlayerLink player={p} /> <span className="text-subtle">{p.team}</span>
                  </span>
                  <span className="shrink-0 font-mono text-fg2 tabular-nums">{formatNumber(p.transfersIn)}</span>
                </div>
                <span aria-hidden className="bar bar-gold mt-1 h-1!">
                  <span style={{ width: `${Math.max(1, (p.transfersIn / max) * 100)}%` }} />
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-subtle">No transfers yet.</p>
        )}
      </div>
      <IntentLink href={`${PATHS.prices}#transfers`} className="more mt-3">
        All transfers →
      </IntentLink>
    </section>
  );
}

/** What the tracked top managers bought and sold this gameweek, with a link to their teams. */
export function EliteMovesPanel({ moves }: { moves: EliteMoves }) {
  const side = (title: string, players: EliteMoves["bought"]) => (
    <div className="min-w-0 flex-1">
      <h3 className="font-mono text-[11px] text-subtle uppercase">{title}</h3>
      {players.length ? (
        <ol className="mt-1.5 flex flex-col gap-1.5">
          {players.map((p, i) => (
            <li key={i} className="flex justify-between gap-2 text-sm md:text-[13px]">
              <span className="min-w-0 truncate">{p.path ? <PlayerLink player={{ name: p.name, path: p.path }} /> : p.name}</span>
              <span className="shrink-0 font-mono text-fg2 tabular-nums">{p.count}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-1.5 text-sm text-subtle">Nobody.</p>
      )}
    </div>
  );
  return (
    <section aria-labelledby="elite-moves" className="panel flex min-w-0 flex-[1_1_260px] flex-col p-4 md:p-5">
      <h2 id="elite-moves" className="kicker">
        Elite moves · GW{moves.gameweek}
      </h2>
      <p className="mt-1.5 text-xs text-subtle">Transfers by {moves.managers} well-known top managers.</p>
      <div className="mt-3 flex flex-1 gap-4">
        {side("Bought", moves.bought)}
        {side("Sold", moves.sold)}
      </div>
      <IntentLink href={PATHS.creatorTeams} className="more mt-3">
        Their teams →
      </IntentLink>
    </section>
  );
}
