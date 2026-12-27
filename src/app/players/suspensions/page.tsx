import type { Metadata } from "next";
import Link from "next/link";
import { formatOwnership } from "@/components/features/players-hub/hub-format";
import {
  BandFigures,
  HubPage,
  HubTable,
  PlayerCell,
  Section,
  type Column,
  TeamName,
} from "@/components/features/players-hub/hub-ui";
import { suspendedAnswer } from "@/lib/answers";
import { getSnapshot } from "@/lib/data";
import { formatUpdatedAt } from "@/lib/fpl";
import { pageMetadata } from "@/lib/metadata";
import {
  BOOKING_THRESHOLDS,
  buildSuspensionWatch,
  MIN_MINUTES_SHARE,
  PLAYERS_HUB_PATHS,
  SEASON_MATCHES,
  type BookingRow,
  type HubPlayer,
  type SuspendedRow,
} from "@/lib/stats/players-hub";

const PATH = PLAYERS_HUB_PATHS.suspensions;

export const metadata: Metadata = pageMetadata({
  title: "FPL suspensions: players banned or one booking away",
  description:
    "Every FPL player suspended now, and the players one yellow card from a Premier League ban, most-owned first, with the matches left before the cut-off.",
  path: PATH,
});

const matches = (n: number) => `${n} ${n === 1 ? "match" : "matches"}`;

/** Player, club and position, which every list starts with. */
const identity = (showAvailability: boolean): Column<HubPlayer>[] => [
  { header: "Player", cell: (p) => <PlayerCell player={p} showAvailability={showAvailability} /> },
  { header: "Club", tone: "muted", bare: true, cell: (p) => <TeamName player={p} /> },
  { header: "Pos", title: "Position", bare: true, cell: (p) => <span className="pos">{p.position}</span> },
];

const owned: Column<HubPlayer> = {
  header: "Owned by",
  title: "Percentage of FPL managers who own the player",
  numeric: true,
  cell: (p) => formatOwnership(p.ownership),
};

const yellows: Column<{ yellowCards: number }> = {
  header: "Yellows",
  title: "Premier League yellow cards this season",
  numeric: true,
  cell: (p) => p.yellowCards,
};

const BOOKINGS: Column<BookingRow>[] = [
  ...identity(true),
  { ...yellows, strong: true, phone: "key" },
  {
    header: "Left",
    title: "The club's league matches left before the cut-off",
    numeric: true,
    cell: (p) => p.matchesLeft,
  },
  owned,
  {
    header: "Next fixture",
    title: "The club's next league match: H is home, A is away",
    cell: ({ nextFixture: f }) =>
      f ? (
        <>
          {f.opponent} ({f.home ? "H" : "A"})
          {f.gameweek !== null && <span className="z ml-1.5 text-sm">GW{f.gameweek}</span>}
        </>
      ) : (
        "—"
      ),
  },
  {
    header: "Ban",
    title: "The ban the player would get, and the yellow card that brings it",
    tone: "prose",
    cell: (p) => `${matches(p.threshold.banMatches)} at ${p.threshold.cards}`,
  },
];

const SUSPENDED: Column<SuspendedRow>[] = [
  ...identity(false),
  { header: "News", tone: "prose", wrap: true, phone: "block", bare: true, cell: (p) => p.news || "—" },
  yellows,
  { header: "Reds", title: "Premier League red cards this season", numeric: true, cell: (p) => p.redCards },
  { ...owned, strong: true, phone: "key" },
];

const Empty = ({ children }: Readonly<{ children: React.ReactNode }>) => (
  <p className="max-w-prose text-[15px] text-subtle">{children}</p>
);

export default function SuspensionsPage() {
  const { bootstrap, fixtures, generatedAt } = getSnapshot();
  const { oneAway, twoAway, twoAwayTotal, suspended } = buildSuspensionWatch(bootstrap, fixtures);

  return (
    <HubPage
      path={PATH}
      title="Suspension watch"
      intro={
        <>
          <p>{suspendedAnswer(suspended)}</p>
          <p>
            Below are the players one yellow card away from a ban, then everyone suspended, most-owned first.
          </p>
          <p>
            For everyone out for another reason, see{" "}
            <Link href={PLAYERS_HUB_PATHS.availability} prefetch={false}>
              Injuries
            </Link>
            .
          </p>
        </>
      }
      note={
        <>
          As of <time dateTime={generatedAt}>{formatUpdatedAt(generatedAt)}</time>. This page counts the league
          yellow cards in FPL&apos;s data; the FA confirms bans.
        </>
      }
      aside={
        <BandFigures
          label="Lists"
          figures={[
            { label: "One booking away", value: oneAway.length, href: "#one-booking" },
            { label: "Suspended now", value: suspended.length, href: "#suspended" },
            { label: "Two bookings away", value: twoAwayTotal, href: "#two-bookings" },
          ]}
        />
      }
    >
      <Section
        id="one-booking"
        title={`One booking from a ban (${oneAway.length})`}
        description={`Players who have played at least ${MIN_MINUTES_SHARE * 100}% of their club's league minutes. "Left" is how many league matches the club has before the cut-off; after that, the same yellow card no longer brings this ban.`}
      >
        {oneAway.length ? (
          <HubTable label="Players one booking from a ban" columns={BOOKINGS} rows={oneAway} />
        ) : (
          <Empty>No player with enough minutes is one yellow card away from a ban that still applies.</Empty>
        )}
      </Section>

      <Section
        id="suspended"
        title={`Suspended now (${suspended.length})`}
        description="Every player FPL marks as suspended, for yellow or red cards, with FPL's news."
      >
        {suspended.length ? (
          <HubTable label="Suspended players" columns={SUSPENDED} rows={suspended} />
        ) : (
          <Empty>FPL doesn&apos;t mark any player as suspended right now.</Empty>
        )}
      </Section>

      <Section
        id="two-bookings"
        title="Two bookings away"
        description={
          twoAwayTotal > twoAway.length
            ? `The ${twoAway.length} most-owned of the ${twoAwayTotal} players two yellow cards from a ban, by the same minutes rule.`
            : "Players two yellow cards from a ban, by the same minutes rule."
        }
      >
        {twoAway.length ? (
          <HubTable label="Players two bookings from a ban" columns={BOOKINGS} rows={twoAway} />
        ) : (
          <Empty>No player with enough minutes is two yellow cards away from a ban that still applies.</Empty>
        )}
      </Section>

      <Section id="rules" title="How yellow-card bans work">
        <div className="max-w-prose space-y-2.5 text-[15px] leading-normal text-fg2">
          <ul className="list-disc space-y-1 pl-5">
            {BOOKING_THRESHOLDS.map((t) => (
              <li key={t.cards}>
                <strong className="font-semibold text-fg">{t.cards} yellow cards</strong>{" "}
                {t.byMatch === SEASON_MATCHES ? "by the end of the season" : `in the club's first ${t.byMatch} league matches`}
                : a {t.banMatches}-match ban.
              </li>
            ))}
          </ul>
          <p>
            The cut-offs count each club&apos;s own league matches, not gameweeks, so a club with a game in hand
            reaches them later. A player on 4 yellow cards when the first cut-off passes is safe until 10.
          </p>
          <p>
            Only Premier League yellow cards count here: the cups keep their own totals. A red card brings its own
            ban. Neither a red card nor a ban already served sets the yellow-card count back to zero.
          </p>
        </div>
      </Section>
    </HubPage>
  );
}
