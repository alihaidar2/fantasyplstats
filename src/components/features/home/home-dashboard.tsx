// The home page in the Matchday design: the band (the gameweek, its top
// scorers as shirt cards and the countdown to the next deadline), the figure
// strip that overlaps it, the recap as "The story of the week", then transfers
// in, the easiest fixtures, price moves, chips, the elite managers' moves and
// the tools. Server components with no hooks (the countdown aside): they ship
// no client JavaScript. Links to big pages are IntentLinks, so opening the
// home page doesn't download them all. The shared pieces (a section's
// heading, a card, a player's shirt tile, the price cards) are also the
// Deadline briefing's.

import Link from "next/link";
import { IntentLink } from "@/components/common/intent-link";
import { LocalDeadline } from "@/components/common/local-time";
import { Fx, FxKey } from "@/components/common/fx";
import { Shirt } from "@/components/common/shirt";
import { AsOf, PriceAndMove, PriceNow, UnlessNews, type Built } from "@/components/features/news/news-figures";
import { formatNumber } from "@/components/features/players/player-format";
import { Band } from "@/components/layout/band";
import type {
  HomeCaptain,
  HomeGameweek,
  HomeKpi,
  HomeRecap,
  HomeScorer,
  HomeStory,
  KitLookup,
  PriceMove,
  StoryPlayer,
  ThisWeek,
  TransferTarget,
} from "@/lib/home";
import type { EliteMoves } from "@/lib/manager-pages";
import type { ProjectionRow } from "@/lib/projection-pages";
import { AVERAGE_RULE, type Availability } from "@/lib/fpl/transforms";
import { PATHS, playerPath, REMINDERS_ID } from "@/lib/site";
import { cn } from "@/lib/utils";
import { Countdown } from "./countdown";
import styles from "./matchday.module.css";

// ─── Shared pieces ──────────────────────────────────────────────────────────

/** The `pos-*` class of a position code, which sets the position's colour and tint for a chip, a tile or a bar. */
export function posClass(position: string | null | undefined): string | undefined {
  return position === "GKP" ? "pos-gk" : position === "DEF" ? "pos-def" : position === "MID" ? "pos-mid" : position === "FWD" ? "pos-fwd" : undefined;
}

/** The space above a section: 40 px on phones, 52 px from md. */
export const SECTION = "mt-10 min-w-0 md:mt-[52px]";
/** A card with its padding. */
export const CARD = "panel min-w-0 px-4 py-[18px] md:px-6 md:py-[22px]";
/** A link in a card's or a section's corner, with room to tap it. */
export const MORE = "more -my-2.5 py-2.5";
/** A row of a list in a card: 56 px, a hairline between rows. */
export const ROW = "flex min-h-14 items-center gap-3 border-t border-row-line py-1.5 first:border-t-0";
/** A player's or a club's name in a row. */
export const NAME = "block truncate leading-6 font-[650] tracking-[-0.01em]";
/** The quiet second line under a name. */
export const SUB = "block truncate text-sm leading-[1.35] text-subtle";
const UNDERLINE = "underline-offset-[3px] hover:underline";

/** A section's title on the page, a line under it and a link in its corner. */
export function SectionHead({ id, title, note, children }: { id: string; title: React.ReactNode; note?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-3.5 flex items-start justify-between gap-3 md:mb-[18px] md:items-center">
      <div className="min-w-0">
        <h2 id={id} className="sec-title">
          {title}
        </h2>
        {note && <p className="mt-[3px] text-subtle">{note}</p>}
      </div>
      {children}
    </div>
  );
}

/** A card's title with a link in its corner. */
export function CardHead({ id, title, children }: { id?: string; title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-3">
      <h3 id={id} className="kicker">
        {title}
      </h3>
      {children}
    </div>
  );
}

/** A small shirt on its position's tint (a neutral well without a position). */
export function Tile({ club, position, className }: { club: string; position?: string | null; className?: string }) {
  return (
    <span className={cn("shirt-tile", posClass(position), className)}>
      <Shirt club={club} />
    </span>
  );
}

/** A player's name, linked to their page when the snapshot knows them. */
export function PlayerLink({ player, className }: { player: { name: string; path?: string | null }; className?: string }) {
  return player.path ? (
    <Link href={player.path} prefetch={false} className={cn(UNDERLINE, className)}>
      {player.name}
    </Link>
  ) : (
    <span className={className}>{player.name}</span>
  );
}

/** A rise or a fall: an arrow and a colour, never the colour alone. */
function Trend({ up, children, className }: { up: boolean; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("whitespace-nowrap", up ? "text-brand" : "text-danger", className)}>
      <span aria-hidden>{up ? "▲" : "▼"} </span>
      {children}
    </span>
  );
}

const COMPACT = new Intl.NumberFormat("en-GB", { notation: "compact", maximumSignificantDigits: 3 });
/** 333,146 -> "333k", 11,400,000 -> "11.4m" */
const compact = (n: number) => COMPACT.format(n).toLowerCase();

const since = (data: Pick<ThisWeek, "sinceGameweek">) => (data.sinceGameweek ? `since the Gameweek ${data.sinceGameweek} deadline` : "since the last deadline");

// ─── The band ───────────────────────────────────────────────────────────────

/** A player as a card: the shirt on the position's tint, the name, a line and a big figure. The whole card is the link. */
function PlayerCard({
  player,
  club,
  position,
  sub,
  shirt,
  className,
  children,
}: {
  player: { name: string; path: string };
  club: string;
  position: string | null;
  sub: React.ReactNode;
  /** The shirt's width in px. */
  shirt: number;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={player.path}
      prefetch={false}
      className={cn(
        "flex h-full min-w-0 flex-col rounded-[18px] bg-panel p-1.5 text-fg shadow-card transition-transform hover:-translate-y-[3px]",
        posClass(position),
        className,
      )}
    >
      <span className="relative grid place-items-center rounded-[13px] bg-(--pos-tint,var(--sunk)) pt-8 pb-2.5 md:pt-3.5">
        {position && <span className="pos absolute top-[7px] left-[7px]">{position}</span>}
        <Shirt club={club} size={shirt} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col px-1.5 pt-2 pb-1.5">
        <span className="block truncate leading-tight font-[750] tracking-[-0.02em]">{player.name}</span>
        <span className="block text-[13px] leading-[1.35] text-subtle">{sub}</span>
        {children}
      </span>
    </Link>
  );
}

/** The gameweek's top scorers as three shirt cards, the best in the middle and a step higher. */
function Podium({ gameweek, scorers }: { gameweek: number; scorers: HomeScorer[] }) {
  const podium = scorers.length === 3;
  const order = podium ? [scorers[1], scorers[0], scorers[2]] : scorers;
  const step = ["mt-7 md:mt-11", "", "mt-10 md:mt-16"];
  return (
    <ol aria-label={`Top scorers of Gameweek ${gameweek}`} className="grid max-w-[620px] grid-cols-[1fr_1.12fr_1fr] items-start gap-2 md:gap-3.5">
      {order.map((p, i) => (
        <li key={p.id} className={cn("min-w-0", podium && step[i])}>
          <PlayerCard
            player={p}
            club={p.team}
            position={p.position}
            shirt={84}
            className="max-md:rounded-2xl max-md:[&_svg]:h-14 max-md:[&_svg]:w-[58px]"
            sub={
              <span className="block min-h-[3.4rem] md:min-h-9">
                {p.clubName || p.team}
                {p.detail && `, ${p.detail}`}
              </span>
            }
          >
            <span className="mt-auto block pt-1 text-[22px] leading-[1.1] font-[850] tracking-[-0.04em] md:text-[32px]">
              {formatNumber(p.points)} <abbr title="points" className="no-underline">pts</abbr>
            </span>
          </PlayerCard>
        </li>
      ))}
    </ol>
  );
}

/** A clock, for the deadline line (the top bar's icon). */
function Clock() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l3 2M9 2h6" />
    </svg>
  );
}

/**
 * The band: "Gameweek 16 is settled" with its one-line summary, the two
 * actions, the next deadline with its countdown, and the top scorers on the
 * right. Before the season starts, the site's intro and the first deadline.
 */
export function HomeHeader({ gameweek, deadline }: { gameweek: HomeGameweek | null; deadline: ThisWeek["deadline"] }) {
  return (
    <Band
      overlap={Boolean(gameweek?.kpis.length)}
      // The title is about the gameweek, so this is all that tells a first visitor what the site is.
      crumb={gameweek ? "Free Fantasy Premier League stats and tools" : undefined}
      title={
        gameweek ? (
          <>
            <span className="sr-only">FPL Stats: </span>
            {gameweek.title}
          </>
        ) : (
          "Fantasy Premier League fixtures and player stats"
        )
      }
      long={!gameweek}
      lead={
        gameweek
          ? gameweek.lead || undefined
          : "The next deadline, the easiest runs of fixtures and this week's price and transfer moves."
      }
      actions={
        <>
          <IntentLink href={PATHS.planner} className="btn btn-brand max-sm:flex-1 max-sm:px-3.5">
            Plan my squad
          </IntentLink>
          {gameweek && (
            <Link href={gameweek.path} prefetch={false} className="btn max-sm:flex-1 max-sm:px-3.5">
              See the results
            </Link>
          )}
          <p className="mt-2 flex basis-full items-start gap-2.5 text-[15px] md:mt-4 md:text-base">
            <span className="mt-0.5">
              <Clock />
            </span>
            {deadline ? (
              <span className="flex flex-wrap gap-x-2.5">
                <span>
                  <span className="sr-only">Next deadline: </span>
                  <time dateTime={deadline.time} className="font-bold">
                    Gameweek {deadline.gameweek}, {deadline.label}
                  </time>
                  <LocalDeadline iso={deadline.time} />
                </span>
                {/* On a line of its own: its room is wider than its words, so a link beside it would move when they come. */}
                <Countdown iso={deadline.time} className="basis-full" />
                <IntentLink href={PATHS.briefing} className="font-bold underline decoration-white/50 underline-offset-[3px] hover:decoration-white">
                  Deadline briefing
                </IntentLink>
                <IntentLink href={`${PATHS.briefing}#${REMINDERS_ID}`} className="font-bold underline decoration-white/50 underline-offset-[3px] hover:decoration-white">
                  Get reminders
                </IntentLink>
              </span>
            ) : (
              "The season's last deadline has passed."
            )}
          </p>
        </>
      }
      aside={gameweek && gameweek.topScorers.length > 0 ? <Podium gameweek={gameweek.gameweek} scorers={gameweek.topScorers} /> : undefined}
    />
  );
}

// ─── The figure strip ───────────────────────────────────────────────────────

function Kpi({ kpi }: { kpi: HomeKpi }) {
  const nameIsValue = kpi.player && !kpi.note;
  const name = kpi.player && (
    <PlayerLink player={kpi.player} className={nameIsValue ? undefined : "font-[650] text-fg underline decoration-edge hover:decoration-current"} />
  );
  return (
    <div>
      <dt>{kpi.label}</dt>
      <dd className={nameIsValue ? "word" : undefined}>{nameIsValue ? name : kpi.value}</dd>
      {kpi.note && <dd className="truncate">{kpi.player ? name : kpi.note}</dd>}
    </div>
  );
}

/** FPL's numbers for the gameweek as the figure strip that overlaps the band (the shared `strip`; the band is told with `overlap`). */
export function KpiTiles({ gameweek }: { gameweek: HomeGameweek }) {
  if (!gameweek.kpis.length) return null;
  return (
    <section aria-labelledby="gw-numbers">
      <h2 id="gw-numbers" className="sr-only">
        Gameweek {gameweek.gameweek} in numbers
      </h2>
      <dl className="strip">
        {gameweek.kpis.map((k) => (
          <Kpi key={k.label} kpi={k} />
        ))}
      </dl>
    </section>
  );
}

// ─── The story of the week ──────────────────────────────────────────────────

const STORY_TEXT = "text-[15.5px] leading-normal text-fg2";
const WELL = "well min-w-0 px-3.5 py-3";
const WELL_LABEL = "block truncate text-sm text-subtle";
const WELL_FIGURE = "text-[26px] leading-[1.15] font-[850] tracking-[-0.045em] md:text-[30px]";

/**
 * The captaincy card's figures as wells: the captain's score, the card's own
 * tiles, and how many own them. A tile about another player (a better
 * captain) is a line under the wells, so it isn't read as the captain's.
 */
function CaptainFigures({ captain }: { captain: HomeCaptain }) {
  const own = captain.tiles.filter((t) => !t.player);
  const others = captain.tiles.filter((t) => t.player);
  const wells = 1 + own.length + (captain.ownership != null ? 1 : 0);
  return (
    <>
      <dl
        className="mt-[18px] grid grid-cols-2 gap-2.5 md:mt-[26px] md:grid-cols-[repeat(var(--n),minmax(0,1fr))]"
        style={{ "--n": wells } as React.CSSProperties}
      >
        <div className={WELL}>
          <dt className={WELL_LABEL}>
            <PlayerLink player={captain} />
          </dt>
          <dd className={WELL_FIGURE}>{formatNumber(captain.points)}</dd>
          <dd className={WELL_LABEL}>points</dd>
        </div>
        {own.map((t, i) => (
          <div key={i} className={WELL}>
            <dt className={cn(WELL_LABEL, "first-letter:uppercase")}>{t.label}</dt>
            <dd className={WELL_FIGURE}>{t.value}</dd>
          </div>
        ))}
        {captain.ownership != null && (
          <div className={WELL}>
            <dt className={WELL_LABEL}>Owned by</dt>
            <dd className={WELL_FIGURE}>{formatNumber(captain.ownership, Number.isInteger(captain.ownership) ? 0 : 1)}%</dd>
            <dd className={WELL_LABEL}>of managers</dd>
          </div>
        )}
      </dl>
      {others.map((t, i) => (
        <p key={i} className="mt-3 text-sm text-subtle">
          <b className="font-[650] text-fg">{t.player}</b>: {t.value} {t.label}
        </p>
      ))}
    </>
  );
}

/** A player on a story card: a shirt tile when the snapshot knows them, and their name. */
function StoryTile({ player }: { player: StoryPlayer }) {
  return player.kit ? <Tile club={player.kit.club} position={player.kit.position} /> : null;
}

function StoryGraphic({ story }: { story: HomeStory }) {
  switch (story.kind) {
    case "matches": {
      const big = story.matches.length === 1;
      const side = (club: { name: string; short: string | null }, away: boolean) => (
        <span className={cn("flex min-w-0 items-center gap-x-3 gap-y-1 max-sm:flex-col max-sm:text-center", away && "sm:flex-row-reverse sm:text-right")}>
          {club.short && <Shirt club={club.short} size={big ? 44 : 30} />}
          <b className="min-w-0 font-bold max-sm:text-[15px]">{club.name}</b>
        </span>
      );
      return (
        <ul className="my-3 flex flex-col gap-2">
          {story.matches.map((m, i) => (
            <li key={i} className="well grid grid-cols-[1fr_auto_1fr] items-center gap-3.5 rounded-[18px] p-3.5">
              {side(m.home, false)}
              <strong className={cn("font-[850] tracking-[-0.04em] whitespace-nowrap", big ? "text-[34px] leading-none" : "text-2xl")}>{m.score}</strong>
              {side(m.away, true)}
            </li>
          ))}
        </ul>
      );
    }
    case "transfers":
      return (
        <ul className="my-3 grid grid-cols-[repeat(auto-fit,minmax(96px,1fr))] gap-2.5">
          {story.moves.map((m, i) => (
            <li key={i} className="well min-w-0 rounded-[18px] p-2.5 md:p-3">
              <StoryTile player={m} />
              <PlayerLink player={m} className={cn(NAME, "mt-2")} />
              <Trend up={m.direction === "in"} className="block text-[13px] font-[650] md:text-sm">
                {formatNumber(m.netTransfers)}
                <span className="sr-only"> net transfers {m.direction}</span>
              </Trend>
              {m.points != null && (
                <b className="text-xl font-extrabold tracking-[-0.03em]">
                  {formatNumber(m.points)} <abbr title="points" className="no-underline">pts</abbr>
                </b>
              )}
            </li>
          ))}
        </ul>
      );
    case "players":
      return (
        <ul className="mb-2">
          {story.players.map((p, i) => (
            <li key={i} className={ROW}>
              <StoryTile player={p} />
              <span className="min-w-0 flex-1">
                <PlayerLink player={p} className={NAME} />
                {(p.detail || p.kit) && <span className={SUB}>{[p.kit?.clubName, p.detail].filter(Boolean).join(", ")}</span>}
              </span>
              <span className="text-[17px] font-[750] tracking-[-0.02em] whitespace-nowrap">
                {formatNumber(p.points)} <abbr title="points" className="no-underline">pts</abbr>
              </span>
            </li>
          ))}
        </ul>
      );
    case "notes":
      return (
        <ul>
          {story.items.map((n, i) => (
            <li key={i} className={cn(ROW, "min-h-0 py-2.5", STORY_TEXT)}>
              {n.player && <StoryTile player={n.player} />}
              <span className="min-w-0 flex-1">
                {n.player && (
                  <>
                    <PlayerLink player={n.player} className="font-[650] text-fg" />{" "}
                  </>
                )}
                {n.text}
                {n.points != null && ` (${formatNumber(n.points)} ${n.points === 1 ? "point" : "points"})`}
              </span>
            </li>
          ))}
        </ul>
      );
  }
}

/**
 * "The story of the week": the latest recap as the lead card (its headline,
 * the captaincy card's sentence and figures, and the captain's shirt), with
 * the next few story cards beside it. A recap of paragraphs gets the lead
 * card alone, with its first paragraph.
 */
export function RecapPanel({ latest }: { latest: HomeRecap }) {
  const { recap, figures, lines, captain, stories } = latest;
  const text = captain?.text ?? (recap.body.kind === "paragraphs" ? lines[0]?.text : recap.summary);
  return (
    <section aria-labelledby="latest-recap" className={SECTION}>
      <SectionHead id="latest-recap" title={latest.lastSeason ? "From last season" : "The story of the week"} note={`The AI recap of Gameweek ${recap.gameweek}, ${latest.seasonLabel}`} />
      <div className={cn("grid gap-3 md:gap-[18px]", stories.length > 0 && "lg:grid-cols-[1.12fr_1fr]")}>
        <article className="panel flex min-w-0 flex-col px-4 py-[18px] md:p-7">
          <div className={cn("grid flex-1 items-center gap-4 md:gap-7", captain?.kit && "md:grid-cols-[1fr_216px]")}>
            <div className="min-w-0">
              <h3 className="mb-3.5 text-[28px] leading-[1.05] font-[850] tracking-[-0.04em] text-balance md:text-[40px]">
                <IntentLink href={recap.path} className={UNDERLINE}>
                  {recap.headline}
                </IntentLink>
              </h3>
              {text && <p className="max-w-prose text-base text-fg2 md:text-[17px]">{text}</p>}
              {captain?.badge && <p className="pill mt-3">{captain.badge}</p>}
              <p className="mt-5 flex flex-wrap gap-3">
                <IntentLink href={recap.path} className="btn btn-brand min-h-[50px] max-sm:flex-1 max-sm:px-3">
                  Read the recap
                </IntentLink>
                <IntentLink href={PATHS.recaps} className="btn min-h-[50px] max-sm:flex-1 max-sm:px-3">
                  All recaps
                </IntentLink>
              </p>
            </div>
            {captain?.kit && (
              <div
                className={cn(
                  "relative grid min-h-[150px] place-items-center self-stretch rounded-[22px] bg-(--pos-tint,var(--sunk)) max-md:-order-1 md:min-h-[220px]",
                  "max-md:[&_svg]:h-[107px] max-md:[&_svg]:w-28",
                  posClass(captain.kit.position),
                )}
              >
                <Shirt club={captain.kit.club} size={170} />
                <span aria-hidden className="absolute right-4 bottom-4 grid size-11 place-items-center rounded-full bg-fg text-xl font-[850] text-panel">
                  C
                </span>
                <span className="sr-only">
                  {captain.name}, {captain.kit.clubName}: the most-captained player
                </span>
              </div>
            )}
          </div>
          {captain && <CaptainFigures captain={captain} />}
          {figures.length > 0 && <p className="mt-3 text-sm text-subtle">{figures.join(" · ")}</p>}
        </article>
        {stories.length > 0 && (
          <div className="grid content-start gap-3 md:gap-[18px] lg:grid-rows-[auto_auto_1fr]">
            {stories.map((story, i) => (
              <article key={i} className={CARD}>
                <h3 className="kicker">{story.title}</h3>
                <StoryGraphic story={story} />
                {story.text && <p className={cn(STORY_TEXT, story.kind === "players" || story.kind === "notes" ? "mt-2" : undefined)}>{story.text}</p>}
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

// ─── Everyone is buying ─────────────────────────────────────────────────────

/** The most transferred-in players as shirt cards, each with a bar in its position's colour against the most bought. */
export function TransfersPanel({ players, data, built }: { players: TransferTarget[]; data: ThisWeek; built: Built }) {
  const max = Math.max(1, ...players.map((p) => p.transfersIn));
  return (
    <section aria-labelledby="transfers-in" className={SECTION}>
      <SectionHead id="transfers-in" title="Everyone is buying" note={`Most transferred in ${since(data)}`}>
        <IntentLink href={`${PATHS.prices}#transfers`} className={MORE}>
          All transfers
        </IntentLink>
      </SectionHead>
      {players.length ? (
        <ol className={styles.cards} style={{ "--cards": players.length } as React.CSSProperties}>
          {players.map((p) => (
            <li key={p.id} className="min-w-0">
              <PlayerCard player={p} club={p.team} position={p.position} shirt={60} sub={<>{p.team}, <PriceNow inline id={p.id} built={built} price={tenths(p.price)} /></>}>
                <span className="mt-1 block text-[26px] leading-[1.1] font-[850] tracking-[-0.04em]" title={`${formatNumber(p.transfersIn)} transfers in`}>
                  {compact(p.transfersIn)}
                  <span className="sr-only"> transfers in ({formatNumber(p.transfersIn)})</span>
                </span>
                <span aria-hidden className="bar mt-1.5">
                  <span style={{ width: `${Math.max(2, (p.transfersIn / max) * 100)}%` }} />
                </span>
              </PlayerCard>
            </li>
          ))}
        </ol>
      ) : (
        <p className={cn(CARD, "text-subtle")}>No transfers yet.</p>
      )}
    </section>
  );
}

// ─── Easiest fixtures ───────────────────────────────────────────────────────

/** The clubs with the easiest runs: a shirt and a name, a difficulty cell per gameweek, and the average. */
export function FixturesPanel({ data }: { data: ThisWeek }) {
  const range = data.fixtureRange;
  const gameweeks = range ? Array.from({ length: range[1] - range[0] + 1 }, (_, i) => range[0] + i) : [];
  const rangeLabel = range ? (range[0] === range[1] ? `Gameweek ${range[0]}` : `Gameweeks ${range[0]} to ${range[1]}`) : null;
  return (
    <section aria-labelledby="easy-fixtures" className={CARD}>
      <CardHead id="easy-fixtures" title="Easiest fixtures">
        <IntentLink href={PATHS.fixtures} className={MORE}>
          See every club
        </IntentLink>
      </CardHead>
      {data.easiestFixtures.length && range ? (
        <>
          <table className="fx-fit w-full table-fixed border-separate border-spacing-x-0 border-spacing-y-[5px] md:border-spacing-y-1.5 [&_td>.fx]:mx-auto [&_td>.fx]:max-w-40">
            <caption className="sr-only">
              The easiest runs of fixtures, {rangeLabel}, by average FPL difficulty (lower is easier)
            </caption>
            <thead className="text-[13px] text-subtle md:text-sm">
              <tr>
                <th scope="col" className="w-11 text-left font-medium md:w-[200px]">
                  Club
                </th>
                {gameweeks.map((gw) => (
                  <th key={gw} scope="col" className="font-medium">
                    <span className="sr-only">Gameweek </span>
                    <span aria-hidden className="max-md:hidden">
                      GW
                    </span>
                    {gw}
                  </th>
                ))}
                <th scope="col" className="w-9 font-medium md:w-16">
                  <abbr title="Average difficulty" className="no-underline">
                    Avg
                  </abbr>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.easiestFixtures.map((t) => (
                <tr key={t.team}>
                  <th scope="row" className="text-left font-bold">
                    <span className="flex items-center gap-x-3 max-md:flex-col max-md:items-start max-md:text-xs max-md:leading-tight">
                      <Shirt club={t.team} size={30} />
                      <span className="max-md:hidden">{t.name}</span>
                      <abbr title={t.name} className="no-underline md:hidden">
                        {t.team}
                      </abbr>
                    </span>
                  </th>
                  {t.weeks.map((week, i) => (
                    <td key={i} className="px-0.5 py-0 align-middle md:px-[3px]">
                      <Fx week={week} />
                    </td>
                  ))}
                  <td className="text-center text-[15px] font-extrabold tracking-[-0.03em] md:text-[19px]">{t.average.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
            <FxKey>
              <span>{AVERAGE_RULE}.</span>
            </FxKey>
            <IntentLink href={PATHS.swings} className={MORE}>
              Fixture swings
            </IntentLink>
          </div>
        </>
      ) : (
        <p className="text-subtle">No fixtures left to plan for this season.</p>
      )}
    </section>
  );
}

// ─── Prices ─────────────────────────────────────────────────────────────────

const tenths = (millions: number) => Math.round(millions * 10);

function PriceCard({ title, id, moves, built, children }: { title: string; id?: string; moves: PriceMove[]; built: Built; children?: React.ReactNode }) {
  return (
    <div className={CARD}>
      <CardHead id={id} title={title}>
        {children}
      </CardHead>
      <ul>
        {moves.map((m) => (
          <li key={m.id} className={ROW}>
            <Tile club={m.team} position={m.position} />
            <span className="min-w-0 flex-1">
              <PlayerLink player={m} className={NAME} />
              <span className={SUB}>
                {m.clubName}, {formatNumber(m.ownership, 1)}% own
              </span>
            </span>
            <span className="text-right text-[17px] leading-tight font-[750] tracking-[-0.02em] whitespace-nowrap">
              <PriceAndMove id={m.id} built={built} price={tenths(m.price)} change={tenths(m.change)} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Prices going up and going down since the last deadline, a card each (one card when only one way moved). */
export function PricesPanel({ data, built }: { data: Pick<ThisWeek, "sinceGameweek" | "risers" | "fallers">; built: Built }) {
  const all = (
    <IntentLink href={PATHS.prices} className={MORE}>
      All changes
    </IntentLink>
  );
  const { risers, fallers } = data;
  return (
    <section aria-labelledby="price-moves" className="min-w-0">
      <h3 id="price-moves" className="sr-only">
        Price changes {since(data)}
      </h3>
      {risers.length || fallers.length ? (
        <div className={cn("grid gap-3 md:gap-[18px]", risers.length > 0 && fallers.length > 0 && "md:grid-cols-2")}>
          {risers.length > 0 && (
            <PriceCard title="Prices going up" moves={risers} built={built}>
              {!fallers.length && all}
            </PriceCard>
          )}
          {fallers.length > 0 && (
            <PriceCard title="Prices going down" moves={fallers} built={built}>
              {all}
            </PriceCard>
          )}
        </div>
      ) : (
        <div className={CARD}>
          <CardHead title="Price changes">{all}</CardHead>
          <p className="text-subtle">No price changes yet.</p>
        </div>
      )}
    </section>
  );
}

/** The biggest price moves in one card, up beside down: the home page's short version of PricesPanel. */
function PriceMovesCard({ data, built }: { data: Pick<ThisWeek, "sinceGameweek" | "risers" | "fallers">; built: Built }) {
  const side = (title: string, moves: PriceMove[]) => (
    <div className="min-w-0">
      <h4 className="text-[15px] font-[650] text-subtle">{title}</h4>
      {moves.length ? (
        <ul>
          {moves.map((m) => (
            <li key={m.id} className={cn(ROW, "max-sm:gap-2")}>
              <Tile club={m.team} position={m.position} className="max-sm:hidden" />
              <span className="min-w-0 flex-1">
                <PlayerLink player={m} className={NAME} />
                <span className={cn(SUB, "max-sm:text-[13px]")}>{m.clubName}</span>
              </span>
              <span className="text-right text-base leading-tight font-[750] tracking-[-0.02em] whitespace-nowrap">
                <PriceAndMove id={m.id} built={built} price={tenths(m.price)} change={tenths(m.change)} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-subtle">Nobody.</p>
      )}
    </div>
  );
  return (
    <section aria-labelledby="price-moves" className={CARD}>
      <CardHead id="price-moves" title="Price changes">
        <IntentLink href={PATHS.prices} className={MORE}>
          All changes
        </IntentLink>
      </CardHead>
      <p className="text-sm text-subtle">The most-owned players whose price moved {since(data)}.</p>
      <p className="text-sm text-subtle">
        <AsOf built={built} what="List" fresh="Prices" />
      </p>
      {data.risers.length || data.fallers.length ? (
        <div className="mt-3 grid grid-cols-2 gap-4 md:gap-[26px]">
          {side("Up", data.risers.slice(0, HOME_LIST))}
          {side("Down", data.fallers.slice(0, HOME_LIST))}
        </div>
      ) : (
        <p className="mt-2 text-subtle">No price changes yet.</p>
      )}
    </section>
  );
}

/** How many players the expected-points card lists, and the price card lists each way. */
export const HOME_LIST = 4;

/**
 * The highest expected points for the next gameweek beside the price moves.
 * The estimates are the site's own, and the card says so and links to their
 * record. Without them (no gameweek is next) the two price cards stay.
 */
export function ExpectedAndPrices({ rows, gameweek, data, built }: { rows: (ProjectionRow & { availability: Availability | null })[]; gameweek: number | null; data: ThisWeek; built: Built }) {
  if (gameweek === null || rows.length === 0) return <PricesPanel data={data} built={built} />;
  return (
    <div className="grid gap-3 md:gap-[18px] lg:grid-cols-2">
      <section aria-labelledby="expected" className={CARD}>
        <CardHead id="expected" title="Highest expected points">
          <IntentLink href={PATHS.projections} className={MORE}>
            See the top 50
          </IntentLink>
        </CardHead>
        <p className="text-sm text-subtle">This site&apos;s estimates for Gameweek {gameweek}, and how likely each player is to start.</p>
        <p className="text-sm text-subtle">
          <AsOf built={built} what="Estimates" fresh="Injury news" />
        </p>
        <ol className="mt-1.5">
          {rows.map((p) => (
            <li key={p.id} className={ROW}>
              <Tile club={p.team} position={p.position} />
              <span className="min-w-0 flex-1">
                <PlayerLink player={{ name: p.name, path: playerPath(p) }} className={NAME} />
                <span className={SUB}>
                  <UnlessNews id={p.id} built={built} flag={p.availability ?? undefined}>
                    {p.team} · {p.fixtures}
                  </UnlessNews>
                </span>
              </span>
              <span className="text-right whitespace-nowrap">
                <span className="block text-[17px] leading-tight font-[750] tracking-[-0.02em]">
                  {formatNumber(p.points, 1)}
                  <span className="sr-only"> expected points</span>
                </span>
                {p.startChance !== null && (
                  <span className="block text-sm text-subtle">
                    <UnlessNews id={p.id} built={built} flag={p.availability ?? undefined} news="before the news">
                      {Math.round(p.startChance * 100)}% start
                    </UnlessNews>
                  </span>
                )}
              </span>
            </li>
          ))}
        </ol>
      </section>
      <PriceMovesCard data={data} built={built} />
    </div>
  );
}

// ─── How managers played it ─────────────────────────────────────────────────

/** A chip's token: its letters on one of the four position colours (the one place they don't mean a position). */
const CHIP_TOKENS: Record<string, { letters: string; colour: string }> = {
  "3xc": { letters: "TC", colour: "pos-fwd" },
  bboost: { letters: "BB", colour: "pos-mid" },
  freehit: { letters: "FH", colour: "pos-def" },
  wildcard: { letters: "WC", colour: "pos-gk" },
};

/** How many managers played each chip: a token, a bar against the most played, the count and its share of managers. */
export function ChipsPanel({ gameweek, wide }: { gameweek: HomeGameweek; /** Alone in its row: the chips go two across. */ wide?: boolean }) {
  const max = Math.max(1, ...gameweek.chips.map((c) => c.played));
  return (
    <section aria-labelledby="chips" className={CARD}>
      <CardHead id="chips" title="Chips played" />
      {gameweek.chips.length ? (
        <ul className={cn(wide && "gap-x-10 md:grid md:grid-cols-2 md:[&>li:nth-child(2)]:border-t-0")}>
          {gameweek.chips.map((c) => {
            const token = CHIP_TOKENS[c.chip];
            return (
              <li key={c.chip} className={ROW}>
                <span
                  aria-hidden
                  className={cn(
                    "grid size-11 shrink-0 place-items-center rounded-full text-xs font-extrabold",
                    token ? "bg-(--pos) text-(--pos-on) shadow-[inset_0_0_0_3px_var(--pos),inset_0_0_0_5px_rgb(255_255_255/0.5)]" : "bg-nav-active text-fg2",
                    token?.colour,
                  )}
                >
                  {token?.letters ?? c.label.slice(0, 2).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className={NAME}>{c.label}</span>
                    <span className="text-[17px] font-[750] tracking-[-0.02em]">{formatNumber(c.played)}</span>
                  </span>
                  <span className="mt-1 flex items-center gap-3">
                    <span aria-hidden className="bar flex-1 [--pos:var(--brand)]">
                      <span style={{ width: `${Math.max(1, (c.played / max) * 100)}%` }} />
                    </span>
                    {gameweek.managers != null && (
                      <span className="text-sm whitespace-nowrap text-subtle">{formatNumber((c.played / gameweek.managers) * 100, 1)}% of managers</span>
                    )}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-subtle">No chips played.</p>
      )}
    </section>
  );
}

/** What the tracked top managers bought and sold this gameweek, with a link to their teams. */
export function EliteMovesPanel({ moves, kits }: { moves: EliteMoves; kits: KitLookup }) {
  const side = (title: string, players: EliteMoves["bought"], up: boolean) => (
    <div className="min-w-0">
      <h4 className="text-[15px] font-[650] text-subtle">{title}</h4>
      {players.length ? (
        <ol>
          {players.map((p, i) => {
            const kit = kits(p.path);
            return (
              <li key={i} className={cn(ROW, "max-sm:gap-2")}>
                {kit && <Tile club={kit.club} position={kit.position} className="max-sm:hidden" />}
                <span className="min-w-0 flex-1">
                  <PlayerLink player={p} className={NAME} />
                  {kit && <span className={cn(SUB, "max-sm:text-[13px]")}>{kit.clubName}</span>}
                </span>
                <Trend up={up} className="text-[17px] font-[750]">
                  {p.count}
                  <span className="sr-only"> {up ? "bought" : "sold"}</span>
                </Trend>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="mt-2 text-subtle">Nobody.</p>
      )}
    </div>
  );
  return (
    <section aria-labelledby="elite-moves" className={CARD}>
      <CardHead id="elite-moves" title={`What ${moves.managers} top managers did`}>
        <IntentLink href={PATHS.creatorTeams} className={MORE}>
          See their teams
        </IntentLink>
      </CardHead>
      <p className="text-sm text-subtle">Elite moves: the Gameweek {moves.gameweek} transfers of well-known top managers.</p>
      <div className="mt-3 grid grid-cols-2 gap-4 md:gap-[26px]">
        {side("Bought", moves.bought, true)}
        {side("Sold", moves.sold, false)}
      </div>
    </section>
  );
}

// ─── Tools ──────────────────────────────────────────────────────────────────

/** The tools, one card each; the card's link covers the whole card. */
export function ToolsPanel({ deadline }: { deadline: ThisWeek["deadline"] }) {
  const tools = [
    {
      href: PATHS.planner,
      title: "Squad planner",
      body: "Build your 15, pick your XI and captain, and plan transfers with their points cost and the fixtures ahead.",
      open: "Open the planner",
    },
    {
      href: PATHS.rivals,
      title: "Mini-league hub",
      body: "Your league's table and title race, who your rivals own that you don't, and a weekly recap for the group chat.",
      open: "Open my league",
    },
    {
      href: PATHS.compare,
      title: "Compare players",
      body: "Two to four players side by side: price, ownership, points, form, expected stats and fixtures.",
      open: "Compare players",
    },
    ...(deadline
      ? [
          {
            href: PATHS.briefing,
            title: "Deadline briefing",
            body: `Everything to check before the Gameweek ${deadline.gameweek} deadline on one page: fixtures, injuries, prices and what the experts are doing.`,
            open: "Read the briefing",
          },
        ]
      : []),
  ];
  return (
    <section aria-labelledby="tools" className={SECTION}>
      <SectionHead id="tools" title="Get your team ready" note="Free tools that run in your browser">
        <IntentLink href={PATHS.tools} className={MORE}>
          All tools
        </IntentLink>
      </SectionHead>
      <ul className="grid gap-3 md:grid-cols-[repeat(auto-fit,minmax(260px,1fr))] md:gap-[18px]">
        {tools.map((tool) => (
          <li key={tool.href} className={cn(CARD, "relative flex flex-col")}>
            <h3 className="kicker">{tool.title}</h3>
            <p className="mt-1.5 mb-3 text-[15.5px] text-fg2">{tool.body}</p>
            <IntentLink href={tool.href} className="more mt-auto after:absolute after:inset-0 after:rounded-card">
              {tool.open}
            </IntentLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
