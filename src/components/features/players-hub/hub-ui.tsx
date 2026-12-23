import Link from "next/link";
import type * as React from "react";
import { AvailabilityBadge } from "@/components/features/players/availability-badge";
import { getPositionColor } from "@/hooks/use-player-utils";
import { PATHS, playerPath } from "@/lib/site";
import { PLAYERS_HUB_PATHS, type HubPlayer } from "@/lib/stats/players-hub";
import { cn } from "@/lib/utils";

// Server-rendered building blocks shared by the players hub pages, in the
// dashboard design (the tokens and shared classes in globals.css). No hooks or
// state, so none of this ships JavaScript.

/** A link that jumps to a section further down the page. */
export const JUMP = "chip chip-brand hover:underline";

const HUB_LINKS = [
  { href: PATHS.players, label: "All players" },
  { href: PLAYERS_HUB_PATHS.availability, label: "Injuries" },
  { href: PLAYERS_HUB_PATHS.suspensions, label: "Suspension watch" },
  { href: PLAYERS_HUB_PATHS.prices, label: "Price changes" },
  { href: PLAYERS_HUB_PATHS.value, label: "Value" },
  { href: PLAYERS_HUB_PATHS.setPieces, label: "Set pieces" },
  { href: PLAYERS_HUB_PATHS.template, label: "Template team" },
] as const;

/**
 * Links between the hub's pages, with the current one marked: underlined tabs
 * with no padding before the first, so they start at the heading's left edge.
 * The rule under them is an inset shadow, so the current tab's underline can
 * cover it inside the scrolling list.
 */
export function HubNav({ current }: Readonly<{ current: string }>) {
  return (
    <nav aria-label="Player tools" className="mb-4 overflow-x-auto">
      <ul className="flex w-max min-w-full gap-5 text-sm whitespace-nowrap shadow-[inset_0_-1px_0_var(--line)]">
        {HUB_LINKS.map((l) => (
          <li key={l.href}>
            <Link
              href={l.href}
              prefetch={false}
              aria-current={l.href === current ? "page" : undefined}
              className="inline-flex min-h-11 items-center border-b-2 border-transparent text-nav-fg hover:text-fg aria-[current=page]:border-brand aria-[current=page]:font-medium aria-[current=page]:text-fg"
            >
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Page frame: hub links, the h1 and an intro, then the page's panels. */
export function HubPage({
  path,
  title,
  intro,
  children,
}: Readonly<{ path: string; title: string; intro: React.ReactNode; children: React.ReactNode }>) {
  return (
    <div className="flex flex-col gap-3 md:gap-4">
      <div>
        <HubNav current={path} />
        <h1 className="text-[22px] font-bold tracking-[-0.01em] md:text-2xl">{title}</h1>
        <div className="mt-1.5 max-w-prose space-y-1.5 text-sm leading-normal text-subtle">{intro}</div>
      </div>
      {children}
    </div>
  );
}

export function EmptyState({ title, children }: Readonly<{ title: string; children?: React.ReactNode }>) {
  return (
    <div className="panel max-w-prose p-4 md:p-5">
      <p className="text-[17px] leading-tight font-bold tracking-[-0.01em]">{title}</p>
      {children && <div className="mt-1.5 text-sm leading-normal text-fg2">{children}</div>}
    </div>
  );
}

/** A panel with its heading as a kicker, an optional note beside it and a description under it. */
export function Section({
  id,
  title,
  note,
  description,
  children,
}: Readonly<{
  id: string;
  title: React.ReactNode;
  note?: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
}>) {
  return (
    <section aria-labelledby={id} className="panel scroll-mt-4 p-4 md:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={id} className="kicker">
          {title}
        </h2>
        {note && <p className="font-mono text-xs text-subtle">{note}</p>}
      </div>
      {description && <p className="mt-1.5 max-w-prose text-xs leading-normal text-subtle">{description}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** A heading inside a section, over one of its tables. */
export function SubHeading({ id, children }: Readonly<{ id?: string; children: React.ReactNode }>) {
  return (
    <h3 id={id} className="mb-1.5 text-sm font-semibold">
      {children}
    </h3>
  );
}

/** The club's short name linking to its page. */
export function TeamName({ player }: Readonly<{ player: Pick<HubPlayer, "team" | "teamPath"> }>) {
  return player.teamPath ? (
    <a href={player.teamPath} className="hover:underline">
      {player.team}
    </a>
  ) : (
    player.team
  );
}

export function PositionBadge({ player }: Readonly<{ player: Pick<HubPlayer, "position" | "positionId"> }>) {
  return (
    <span className={cn("chip", getPositionColor(player.positionId))}>
      {player.position}
    </span>
  );
}

/** The player's name linking to their page, with an availability badge when they're flagged. */
export function PlayerName({
  player,
  showAvailability = true,
  className,
}: Readonly<{ player: HubPlayer; showAvailability?: boolean; className?: string }>) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
      <Link
        href={playerPath(player.id)}
        prefetch={false}
        title={player.fullName}
        className="truncate font-medium text-fg hover:underline"
      >
        {player.name}
      </Link>
      {showAvailability && <AvailabilityBadge availability={player.availability} className="shrink-0" />}
    </span>
  );
}

export interface Column<T> {
  header: string;
  /** Explains an abbreviated header. */
  title?: string;
  /** Numbers are right-aligned. */
  numeric?: boolean;
  /** Extra classes for the cells (for example, letting news text wrap). */
  className?: string;
  cell: (row: T) => React.ReactNode;
}

/**
 * A plain, server-rendered table in the shared `tbl` style. On narrow screens
 * it scrolls sideways inside its panel; the first column (the player) stays
 * readable.
 */
export function HubTable<T extends { id: number }>({
  label,
  columns,
  rows,
}: Readonly<{ label: string; columns: Column<T>[]; rows: T[] }>) {
  return (
    <div className="overflow-x-auto">
      <table aria-label={label} className="tbl">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.header} scope="col" className={c.numeric ? "num" : undefined}>
                {c.title ? (
                  <abbr title={c.title} className="no-underline">
                    {c.header}
                  </abbr>
                ) : (
                  c.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {columns.map((c) => (
                <td key={c.header} className={cn(c.numeric && "num", c.className) || undefined}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
