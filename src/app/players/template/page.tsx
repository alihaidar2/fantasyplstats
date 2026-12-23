import type { Metadata } from "next";
import Link from "next/link";
import { AvailabilityBadge } from "@/components/features/players/availability-badge";
import { formatPrice } from "@/components/features/players/player-format";
import { EmptyState, HubPage, Section } from "@/components/features/players-hub/hub-ui";
import { formatOwnership } from "@/components/features/players-hub/hub-format";
import { getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import { playerPath } from "@/lib/site";
import {
  buildTemplateTeam,
  PLAYERS_HUB_PATHS,
  STARTING_BUDGET,
  type HubPlayer,
  type TemplateTeam,
} from "@/lib/stats/players-hub";

const PATH = PLAYERS_HUB_PATHS.template;

export const metadata: Metadata = pageMetadata({
  title: "FPL template team: the most-owned squad and XI",
  description:
    "The Fantasy Premier League template: the valid 15-man squad with the highest ownership, its most-owned starting XI, and what it costs.",
  path: PATH,
});

function PitchPlayer({ player, captain }: Readonly<{ player: HubPlayer; captain?: boolean }>) {
  return (
    <li className="flex w-[6.5rem] flex-col items-center rounded-lg border border-line bg-panel px-1.5 py-1.5 text-center sm:w-32">
      <Link
        href={playerPath(player.id)}
        prefetch={false}
        title={player.fullName}
        className="w-full truncate text-[13px] font-medium hover:underline"
      >
        {player.name}
      </Link>
      <span className="font-mono text-[11px] text-subtle">
        {player.team} · {formatPrice(player.price)}
      </span>
      <span className="font-mono text-xs font-bold text-brand tabular-nums">
        {formatOwnership(player.ownership)}
        <span className="sr-only"> owned</span>
      </span>
      {(captain || player.availability) && (
        <span className="mt-1 flex items-center gap-1">
          {captain && (
            <span className="chip chip-brand px-1.5! py-0! text-[10px]!" title="Most captained">
              C<span className="sr-only">: most captained</span>
            </span>
          )}
          <AvailabilityBadge availability={player.availability} className="px-1 py-0 text-[10px]" />
        </span>
      )}
    </li>
  );
}

/** The XI by line on the pitch, then the bench under it. */
function Pitch({ team }: Readonly<{ team: TemplateTeam }>) {
  return (
    <>
      <div
        className="flex flex-col gap-3 rounded-lg bg-nav-active px-2 py-4"
        aria-label={`Starting XI, ${team.formation}`}
        role="group"
      >
        {team.lines.map((line) => (
          <div key={line.positionId}>
            <h3 className="sr-only">{line.label}</h3>
            <ul className="flex flex-wrap justify-center gap-2 sm:gap-3">
              {line.players.map((p) => (
                <PitchPlayer key={p.id} player={p} captain={team.captain?.id === p.id} />
              ))}
            </ul>
          </div>
        ))}
      </div>
      <h3 className="mt-3 text-center font-mono text-[11px] text-subtle uppercase">Bench</h3>
      <ol className="mt-2 flex flex-wrap justify-center gap-2 sm:gap-3">
        {team.bench.map((p) => (
          <PitchPlayer key={p.id} player={p} />
        ))}
      </ol>
    </>
  );
}

function Stat({ label, value, note }: Readonly<{ label: string; value: string; note?: string }>) {
  return (
    <div className="kpi">
      <dt>{label}</dt>
      <dd>{value}</dd>
      {/* The note wraps: on a phone the tile is too narrow for it on one line. */}
      {note && <dd className="whitespace-normal">{note}</dd>}
    </div>
  );
}

export default function TemplatePage() {
  const { bootstrap } = getSnapshot();
  const team = buildTemplateTeam(bootstrap);
  const captain = team?.captain;
  const captainName = captain && team.lines.flatMap((l) => l.players).find((p) => p.id === captain.id)?.name;

  return (
    <HubPage
      path={PATH}
      title="Template team"
      intro={
        <p>
          The squad most FPL managers are converging on: the valid 15 (2 goalkeepers, 5 defenders, 5 midfielders,
          3 forwards, at most 3 from one club) with the highest combined ownership, and its most-owned starting XI.
          Owning the template protects your rank; beating it takes the players it doesn&apos;t have.
        </p>
      }
    >
      {!team ? (
        <EmptyState title="No template team yet.">
          It appears once FPL publishes ownership for enough players to fill a valid squad.
        </EmptyState>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
            <Stat label="Formation" value={team.formation} />
            <Stat
              label="Squad cost"
              value={formatPrice(team.squadCost)}
              note={
                team.squadCost > STARTING_BUDGET
                  ? `${formatPrice(team.squadCost - STARTING_BUDGET)} over the ${formatPrice(STARTING_BUDGET)} starting budget`
                  : `${formatPrice(STARTING_BUDGET - team.squadCost)} under the ${formatPrice(STARTING_BUDGET)} starting budget`
              }
            />
            <Stat label="Starting XI cost" value={formatPrice(team.startingCost)} />
            <Stat label="Average ownership" value={formatOwnership(team.averageOwnership)} note="Across all 15" />
          </dl>

          <Section
            id="template-xi"
            title={`Most-owned XI (${team.formation})`}
            description={
              <>
                Each player&apos;s share of managers who own them. The XI is the squad&apos;s most-owned players in a
                valid formation (1 goalkeeper, at least 3 defenders, 2 midfielders and 1 forward); the bench is in
                FPL&apos;s order, goalkeeper first.
                {captain && captainName && (
                  <>
                    {" "}
                    C marks {captainName}, the most-captained player in Gameweek {captain.gameweek}.
                  </>
                )}
              </>
            }
          >
            <Pitch team={team} />
          </Section>

          <Section id="effective-ownership" title="Ownership isn't effective ownership">
            <div className="max-w-prose space-y-2 text-sm leading-normal text-fg2">
              <p>
                The percentages here are FPL&apos;s ownership: the share of all
                managers with the player somewhere in their 15, including on the bench and in teams nobody manages
                any more. What decides whether a player&apos;s points gain or cost you rank is{" "}
                <strong className="text-fg">effective ownership</strong> (EO): the share of managers who actually
                start them, with captains counted twice (three times with Triple Captain).
              </p>
              <p>
                A player owned by 60% who is captained by most of them can have an EO well over 100%, so if they
                haul, owners who didn&apos;t captain them still fall behind. A player owned by 30% who sits on most
                benches has an EO far below 30%. FPL doesn&apos;t publish effective ownership; other sites estimate
                it from samples of managers&apos; teams (such as the top 10,000), which this site doesn&apos;t
                fetch.
              </p>
              <p>
                Prices are today&apos;s. Managers who bought before a rise hold the player at a lower selling price,
                so the template&apos;s cost here ({formatPrice(team.squadCost)}) is not what any one manager paid.
                Players with equal ownership are separated by total points.
              </p>
            </div>
          </Section>
        </>
      )}
    </HubPage>
  );
}
