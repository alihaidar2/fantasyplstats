import type { Metadata } from "next";
import Link from "next/link";
import { Shirt } from "@/components/common/shirt";
import { formatPrice } from "@/components/features/players/player-format";
import {
  EmptyState,
  HubPage,
  HubTable,
  hubCss,
  PlayerCell,
  Section,
  ShareBar,
  TeamName,
  type Column,
} from "@/components/features/players-hub/hub-ui";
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
    <li>
      <Link href={playerPath(player.id)} prefetch={false} title={`${player.fullName}, ${player.team}`}>
        <Shirt club={player.team} size={36} />
        {captain && (
          <b className={hubCss.cap}>
            C<span className="sr-only">: most captained</span>
          </b>
        )}
        <span>{player.name}</span>
      </Link>
    </li>
  );
}

/** The band's main thing: the XI by line on a small pitch, shirts over name plates, then the bench. */
function Pitch({ team }: Readonly<{ team: TemplateTeam }>) {
  return (
    <div>
      <div className={hubCss.pitch} aria-label={`Starting XI, ${team.formation}`} role="group">
        {team.lines.map((line) => (
          <ul key={line.positionId} aria-label={line.label}>
            {line.players.map((p) => (
              <PitchPlayer key={p.id} player={p} captain={team.captain?.id === p.id} />
            ))}
          </ul>
        ))}
      </div>
      <div className={hubCss.bench}>
        <h2 id="bench">Bench</h2>
        <ol aria-labelledby="bench">
          {team.bench.map((p) => (
            <PitchPlayer key={p.id} player={p} />
          ))}
        </ol>
      </div>
    </div>
  );
}

type SquadRow = HubPlayer & { role: string; captain: boolean };

const SQUAD: Column<SquadRow>[] = [
  {
    header: "Player",
    cell: (p) => <PlayerCell player={p} />,
  },
  { header: "Club", tone: "muted", bare: true, cell: (p) => <TeamName player={p} /> },
  { header: "Pos", title: "Position", bare: true, cell: (p) => <span className="pos">{p.position}</span> },
  {
    header: "Role",
    tone: "prose",
    bare: true,
    cell: (p) =>
      p.captain ? (
        <>
          {p.role} <span className="chip chip-plain" title="Most captained">C<span className="sr-only">: most captained</span></span>
        </>
      ) : (
        p.role
      ),
  },
  { header: "Price", numeric: true, cell: (p) => formatPrice(p.price) },
  {
    header: "Owned",
    title: "Percentage of FPL managers who own the player",
    numeric: true,
    strong: true,
    phone: "key",
    cell: (p) => <ShareBar percent={p.ownership} text={formatOwnership(p.ownership)} />,
  },
];

function Stat({ label, value, note }: Readonly<{ label: string; value: string; note?: string }>) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
      {note && <dd>{note}</dd>}
    </div>
  );
}

export default function TemplatePage() {
  const { bootstrap } = getSnapshot();
  const team = buildTemplateTeam(bootstrap);
  const captain = team?.captain;
  const squad: SquadRow[] = team
    ? [
        ...team.lines.flatMap((l) => l.players.map((p) => ({ ...p, role: "Starts", captain: captain?.id === p.id }))),
        ...team.bench.map((p, i) => ({ ...p, role: `Bench ${i + 1}`, captain: false })),
      ]
    : [];
  const captainName = captain && team.lines.flatMap((l) => l.players).find((p) => p.id === captain.id)?.name;

  return (
    <HubPage
      path={PATH}
      title="Template team"
      aside={team && <Pitch team={team} />}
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
          <dl className={`panel ${hubCss.strip}`}>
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
            <HubTable label="The template squad" columns={SQUAD} rows={squad} />
          </Section>

          <Section id="effective-ownership" title="Ownership isn't effective ownership">
            <div className="max-w-prose space-y-2 text-[15px] leading-normal text-fg2">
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
