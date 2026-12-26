import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { PlannerShirt } from "@/components/features/tools/planner-shirt";
import { Band } from "@/components/layout/band";
import { getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import { TOOLS_PATHS, type PositionId } from "@/lib/stats/tools";
import styles from "./tools-index.module.css";

export const metadata: Metadata = pageMetadata({
  title: "Free FPL tools: transfers, captains, chips and leagues",
  description:
    "Free Fantasy Premier League tools: a transfer planner, player and captain comparisons, a chip planner, a mini-league hub and a review of your season.",
  path: TOOLS_PATHS.hub,
});

/** A player in a card's picture: real names and figures from the snapshot. */
interface Pick {
  name: string;
  team: string;
  position: PositionId;
  price: string;
  points: number;
  owned: number;
}

/** The season's top scorers, for the pictures: the best three of all, the best two forwards and the two most owned. */
function picks() {
  const { bootstrap } = getSnapshot();
  const teams = new Map(bootstrap.teams.map((t) => [t.id, t.short_name]));
  const all: Pick[] = bootstrap.elements.map((e) => ({
    name: e.web_name,
    team: teams.get(e.team) ?? "",
    position: e.element_type as PositionId,
    price: `£${(e.now_cost / 10).toFixed(1)}m`,
    points: e.total_points,
    owned: Number(e.selected_by_percent),
  }));
  const byPoints = [...all].sort((a, b) => b.points - a.points);
  return {
    top: byPoints.slice(0, 3),
    forwards: byPoints.filter((p) => p.position === 4).slice(0, 2),
    owned: [...all].sort((a, b) => b.owned - a.owned).slice(0, 3),
  };
}

const PICTURE = "h-[168px] overflow-hidden rounded-[18px]";

/** Three shirts on a strip of the planner's pitch, the best of them with the armband. */
function PlannerPicture({ players }: { players: Pick[] }) {
  // The top scorer stands in the middle.
  const order = players.length === 3 ? [players[1], players[0], players[2]] : players;
  return (
    <div className={`${PICTURE} ${styles.pitch} flex items-center justify-around px-3`}>
      {order.map((p) => (
        <span key={p.name} className="relative flex w-[84px] flex-col items-center gap-1.5">
          <PlannerShirt team={p.team} size={p === players[0] ? 60 : 52} />
          {p === players[0] && (
            <span className="absolute top-0 right-0 grid size-6 place-items-center rounded-full bg-fg text-xs font-extrabold text-panel">C</span>
          )}
          <span className="max-w-full truncate rounded-md bg-white px-1.5 text-[13px] leading-5 font-[650] text-[#12261b]">{p.name}</span>
          <span className="rounded-md bg-black/25 px-1.5 text-xs leading-[18px] font-[650] text-white">{p.price}</span>
        </span>
      ))}
    </div>
  );
}

/** Two players side by side, each with a bar of their points. */
function ComparePicture({ players }: { players: Pick[] }) {
  const most = Math.max(1, ...players.map((p) => p.points));
  return (
    <div className={`${PICTURE} flex flex-col justify-center gap-3 bg-sunk px-4`}>
      {players.map((p) => (
        <span key={p.name} className="flex items-center gap-3">
          <PlannerShirt team={p.team} position={p.position} tile="md" />
          <span className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="flex items-baseline justify-between gap-3 text-[15px]">
              <span className="truncate font-[650]">{p.name}</span>
              <span className="font-extrabold tracking-[-0.03em] whitespace-nowrap">{p.points} pts</span>
            </span>
            <span className="bar h-2">
              <span className="bg-fg2!" style={{ width: `${(p.points / most) * 100}%` }} />
            </span>
          </span>
        </span>
      ))}
    </div>
  );
}

/** Who a league owns: shirts in a row, each with its share. */
function RivalsPicture({ players }: { players: Pick[] }) {
  return (
    <div className={`${PICTURE} flex flex-col justify-center gap-2 bg-sunk px-4`}>
      {players.map((p) => (
        <span key={p.name} className="flex items-center gap-3">
          <PlannerShirt team={p.team} position={p.position} tile="sm" />
          <span className="w-[5.5rem] truncate text-[15px] font-[650]">{p.name}</span>
          <span className={`bar h-2 min-w-0 flex-1`}>
            <span className="bg-fg2!" style={{ width: `${Math.min(100, p.owned)}%` }} />
          </span>
          <span className="w-12 text-right text-sm font-[750]">{p.owned.toFixed(0)}%</span>
        </span>
      ))}
    </div>
  );
}

/** The season review's four headline figures, with made-up numbers. */
function SeasonPicture() {
  const figures = [
    ["Captaincy", "+14"],
    ["Transfers", "+22"],
    ["Bench", "−96"],
    ["Hits", "−8"],
  ];
  return (
    <div className={`${PICTURE} grid grid-cols-2 content-center gap-1.5 bg-sunk px-3`}>
      {figures.map(([name, value]) => (
        <span key={name} className="flex flex-col rounded-xl bg-panel px-3 py-1.5 shadow-card">
          <span className="text-[13px] text-subtle">{name}</span>
          <span className="text-[22px] leading-tight font-[850] tracking-[-0.04em]">{value}</span>
        </span>
      ))}
    </div>
  );
}

/** The four chips, each with the kind of figure the planner gives it. */
function ChipsPicture() {
  const chips = [
    ["Bench Boost", "the bench"],
    ["Triple Captain", "the captain again"],
    ["Free Hit", "a squad for a week"],
    ["Wildcard", "a squad to keep"],
  ];
  return (
    <div className={`${PICTURE} flex flex-col justify-center gap-1.5 bg-sunk px-3`}>
      {chips.map(([name, what]) => (
        <span key={name} className="flex items-baseline justify-between gap-2 rounded-xl bg-panel px-3 py-1.5 shadow-card">
          <span className="text-[15px] font-extrabold tracking-[-0.02em] whitespace-nowrap">{name}</span>
          <span className="truncate text-[13px] text-subtle">{what}</span>
        </span>
      ))}
    </div>
  );
}

/** Two captain options with the armband between them undecided. */
function CaptainPicture({ players }: { players: Pick[] }) {
  return (
    <div className={`${PICTURE} grid grid-cols-2 content-center gap-1.5 bg-sunk px-3`}>
      {players.slice(0, 2).map((p) => (
        <span key={p.name} className="flex min-w-0 flex-col items-center gap-1.5 rounded-xl bg-panel px-2 py-3 shadow-card">
          <PlannerShirt team={p.team} position={p.position} tile="md" />
          <span className="max-w-full truncate text-[15px] font-[650]">{p.name}</span>
          <span className="text-[13px] text-subtle">{p.owned.toFixed(0)}% own him</span>
        </span>
      ))}
    </div>
  );
}

interface Tool {
  href: string;
  kicker: string;
  open: string;
  title: string;
  body: string;
  picture: ReactNode;
}

export default function ToolsPage() {
  const { top, forwards, owned } = picks();
  const tools: Tool[] = [
    {
      href: TOOLS_PATHS.planner,
      kicker: "Planner",
      open: "Open the planner",
      title: "Squad and transfer planner",
      body: "Build a 15-player squad within £100.0m and 3 per club, pick your XI and captain, and plan transfers with their points cost and the fixtures ahead.",
      picture: <PlannerPicture players={top} />,
    },
    {
      href: TOOLS_PATHS.compare,
      kicker: "Comparison",
      open: "Compare players",
      title: "Compare players",
      body: "Two to four players side by side: price, ownership, points, form, expected stats, per-90 figures, bonus, defensive contributions and fixtures.",
      picture: <ComparePicture players={forwards} />,
    },
    {
      href: TOOLS_PATHS.rivals,
      kicker: "Mini-league",
      open: "Open my league",
      title: "Mini-league hub",
      body: "Enter your team id and pick a mini-league: the title race, a head to head with any rival, the chips everyone has left, and who your rivals own that you don't.",
      picture: <RivalsPicture players={owned} />,
    },
    {
      href: TOOLS_PATHS.chips,
      kicker: "Chips",
      open: "Plan my chips",
      title: "Chip planner",
      body: "What your Wildcard, Free Hit, Bench Boost and Triple Captain are worth to your own squad over the next three gameweeks, which you have left, and the doubles and blanks FPL has announced.",
      picture: <ChipsPicture />,
    },
    {
      href: TOOLS_PATHS.captain,
      kicker: "Captaincy",
      open: "Compare my captains",
      title: "Captain comparison",
      body: "The captain options in your own squad side by side: expected points, start chance, opponent, penalties, news, recent matches, and who the elite managers and creators captain. It doesn't pick one for you.",
      picture: <CaptainPicture players={owned} />,
    },
    {
      href: TOOLS_PATHS.season,
      kicker: "Season review",
      open: "Review my season",
      title: "Your season",
      body: "Enter your team id and see where your points were won and lost: your captains against the most-captained player, what your transfers brought, your bench, your hits and your chips.",
      picture: <SeasonPicture />,
    },
  ];

  return (
    <>
      <Band
        title="FPL tools"
        lead="Interactive tools on the same FPL data as the rest of the site. They check the rules and do the sums; the decisions are yours."
      />
      <ul className="grid gap-3 md:grid-cols-2 md:gap-[18px] xl:grid-cols-3">
        {tools.map((tool) => (
          // The card's one link covers the whole card (its ::after), so the card is one tab stop and one big target.
          <li key={tool.href} className="panel group relative flex flex-col p-3 md:p-3.5">
            {/* A picture of the tool made from its own pieces; the words below say what it does. */}
            <div aria-hidden>{tool.picture}</div>
            <div className="flex flex-1 flex-col px-1.5 pt-4 pb-1.5 md:px-2.5 md:pb-2.5">
              <p className="kicker">{tool.kicker}</p>
              <h2 className="mt-1 text-[22px] leading-tight font-extrabold tracking-[-0.03em]">{tool.title}</h2>
              <p className="mt-2 mb-5 text-[15.5px] leading-normal text-fg2">{tool.body}</p>
              <Link
                href={tool.href}
                className="btn mt-auto self-start group-hover:brightness-[0.97] after:absolute after:inset-0 after:rounded-[22px] md:after:rounded-card dark:group-hover:brightness-110"
              >
                {tool.open} <span aria-hidden>→</span>
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
