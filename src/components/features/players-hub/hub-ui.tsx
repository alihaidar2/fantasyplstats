import Link from "next/link";
import type * as React from "react";
import { Shirt } from "@/components/common/shirt";
import { AvailabilityBadge } from "@/components/features/players/availability-badge";
import { AvailabilityFlag } from "@/components/features/players/availability-flag";
import { getPositionColor } from "@/hooks/use-player-utils";
import { playerPath } from "@/lib/site";
import type { HubPlayer } from "@/lib/stats/players-hub";
import { cn } from "@/lib/utils";
import { Band } from "@/components/layout/band";
import { HubNav } from "./hub-nav";
import css from "./hub.module.css";

// Server-rendered building blocks shared by the players hub pages, in the
// Matchday design (the tokens and shared classes in globals.css, and
// hub.module.css for what only these pages need). No hooks or state: the only
// JavaScript is the links row's (hub-nav.tsx).

export { HubNav };
/** The hub pages' own classes, for the pieces a page builds itself (the pitch, the club cards). */
export { css as hubCss };

/** The row class that carries a position's colours (the chip, the tile behind a shirt, a bar). */
export const POSITION_CLASS: Readonly<Record<number, string>> = { 1: "pos-gk", 2: "pos-def", 3: "pos-mid", 4: "pos-fwd" };

/**
 * Page frame: the band (the h1, an intro, a note such as "As of ..." and the
 * page's main thing on the right), the links between the players pages, then
 * the page's cards.
 */
export function HubPage({
  path,
  title,
  intro,
  note,
  aside,
  children,
}: Readonly<{
  path: string;
  title: string;
  intro: React.ReactNode;
  /** A smaller line under the intro. */
  note?: React.ReactNode;
  /** The band's right-hand slot: the page's "one main thing". */
  aside?: React.ReactNode;
  children: React.ReactNode;
}>) {
  return (
    <div className={`${css.hub} gap-3 md:gap-[18px]`}>
      <Band title={title} lead={intro} aside={aside}>
        {note && <p className={css.note}>{note}</p>}
      </Band>
      <HubNav current={path} />
      {children}
    </div>
  );
}

export interface BandFigure {
  label: string;
  value: React.ReactNode;
  /** A line under the label, e.g. whose figure it is. */
  note?: React.ReactNode;
  /** Where on the page the figure's list is ("#injured"). */
  href?: string;
}

/** The band's main thing on a list page: its counts, each a link down to its list. */
export function BandFigures({
  label,
  caption,
  figures,
}: Readonly<{ label: string; caption?: string; figures: readonly BandFigure[] }>) {
  return (
    <nav
      aria-label={label}
      className={css.figures}
      data-n={figures.length}
      style={{ "--n": figures.length } as React.CSSProperties}
    >
      {caption && <p>{caption}</p>}
      {figures.map((f) => {
        const body = (
          <>
            <b>{f.value}</b>
            <span>{f.label}</span>
            {f.note && <small>{f.note}</small>}
          </>
        );
        return f.href ? (
          <a key={f.label} href={f.href}>
            {body}
          </a>
        ) : (
          <div key={f.label}>{body}</div>
        );
      })}
    </nav>
  );
}

export function EmptyState({ title, children }: Readonly<{ title: string; children?: React.ReactNode }>) {
  return (
    <div className="panel max-w-prose p-4 md:p-6">
      <p className="text-[19px] leading-tight font-[750] tracking-[-0.02em]">{title}</p>
      {children && <div className="mt-1.5 text-[15px] leading-normal text-fg2">{children}</div>}
    </div>
  );
}

/** A card with its heading as its title, an optional note beside it and a description under it. */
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
    <section aria-labelledby={id} className="panel scroll-mt-4 p-4 md:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={id} className="kicker">
          {title}
        </h2>
        {note && <p className="text-sm text-subtle">{note}</p>}
      </div>
      {description && <p className="mt-1.5 max-w-prose text-sm leading-normal text-subtle">{description}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** A heading inside a section, over one of its tables. */
export function SubHeading({ id, children }: Readonly<{ id?: string; children: React.ReactNode }>) {
  return (
    <h3 id={id} className="mb-1 text-base font-bold">
      {children}
    </h3>
  );
}

/** The club's short name linking to its page. */
export function TeamName({ player }: Readonly<{ player: Pick<HubPlayer, "team" | "teamPath"> }>) {
  return player.teamPath ? <a href={player.teamPath}>{player.team}</a> : player.team;
}

/** A position chip. Inside a row with the position's class (HubTable's rows), `<span className="pos">` is enough. */
export function PositionBadge({ player }: Readonly<{ player: Pick<HubPlayer, "position" | "positionId"> }>) {
  return <span className={cn("chip", getPositionColor(player.positionId))}>{player.position}</span>;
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

/**
 * A player as the hub's lists show one: the club's shirt on the position's
 * tint, the name linking to the player's page, and a round flag when FPL has
 * news. The tint comes from a `pos-*` class on an ancestor (HubTable puts it on
 * the row). The club's code must be beside it as text: `children` go under
 * the name for lists that have no club column.
 */
export function PlayerCell({
  player,
  showAvailability = true,
  children,
}: Readonly<{ player: HubPlayer; showAvailability?: boolean; children?: React.ReactNode }>) {
  const link = (
    <Link href={playerPath(player.id)} prefetch={false} title={player.fullName}>
      {player.name}
    </Link>
  );
  return (
    <span className="pn">
      <span className="shirt-tile">
        <Shirt club={player.team} size={24} />
      </span>
      {children ? (
        <span>
          {link}
          {children}
        </span>
      ) : (
        link
      )}
      {showAvailability && !children && <AvailabilityFlag availability={player.availability} />}
    </span>
  );
}

/** A signed figure: rises in green, falls in red, nothing muted; the sign is in the text. */
export function Signed({ sign, children }: Readonly<{ sign: "positive" | "negative" | "zero"; children: string }>) {
  return <span className={sign === "positive" ? "up" : sign === "negative" ? "dn" : "z"}>{children}</span>;
}

/** A share with its bar (in the row's position colour) beside the figure. */
export function ShareBar({ percent, text }: Readonly<{ percent: number; text: string }>) {
  return (
    <span className="ob">
      <span className="bar">
        <span style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
      </span>
      {text}
    </span>
  );
}

export interface Column<T> {
  header: string;
  /** Explains an abbreviated header. */
  title?: string;
  /** Numbers are right-aligned. */
  numeric?: boolean;
  /** Quieter text: "muted" for a note (a date, a club), "prose" for a sentence. */
  tone?: "muted" | "prose";
  /** The figure the list is about, set bolder. */
  strong?: boolean;
  /** Long text that may wrap (the news). */
  wrap?: boolean;
  /**
   * On a phone, where a row is stacked: "key" puts the figure on the first
   * line, right of the player (one per table); "block" gives the cell a line
   * of its own; "hide" leaves it out. Other cells follow in one line.
   */
  phone?: "key" | "block" | "hide";
  /** On a phone, leave out the label before the value (a position chip, a club, the news). */
  bare?: boolean;
  cell: (row: T) => React.ReactNode;
}

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * One table's column rules, written once for the table instead of as classes
 * on every cell: right-aligned figures and quiet or wrapping columns, and for
 * phones each value's label and where it sits in the stacked row.
 */
function columnCss<T>(id: string, columns: readonly Column<T>[]): string {
  const always: string[] = [];
  const wide: string[] = [];
  const phone: string[] = [];
  columns.forEach((c, i) => {
    const cell = `#${id} td:nth-child(${i + 1})`;
    if (c.numeric) wide.push(`#${id} :is(th,td):nth-child(${i + 1}){text-align:right}`);
    if (c.tone) always.push(`${cell}{color:var(--${c.tone === "muted" ? "subtle" : "fg2"})}`);
    if (c.strong) always.push(`${cell}{font-weight:750}`);
    if (c.wrap) wide.push(`${cell}{white-space:normal;min-width:16rem;max-width:28rem}`);
    if (i === 0) return;
    if (c.phone === "hide") {
      phone.push(`${cell}{display:none}`);
      return;
    }
    if (!c.bare) phone.push(`${cell}::before{content:"${c.header} "}`);
    if (c.phone === "block") phone.push(`${cell}{display:block;margin:0}`);
    if (c.phone === "key") {
      phone.push(
        `${cell}{position:absolute;top:8px;right:0;margin:0;text-align:right;font-size:16px;font-weight:750;line-height:1.2;color:var(--fg)}`,
        `${cell}::before{display:block;font-size:12px}`,
        `#${id} td:first-child{padding-right:88px}`,
      );
    }
  });
  return `${always.join("")}@media (width>=48rem){${wide.join("")}}@media (width<48rem){${phone.join("")}}`;
}

/**
 * A plain, server-rendered table in the shared `tbl` style with dense rows.
 * The first column is the player (PlayerCell). On a wide screen it may scroll
 * sideways inside its card if it must; on a phone each row is stacked: the
 * player and the key figure, then the other figures with their labels.
 * `label` names the table and must be unique on its page.
 */
export function HubTable<T extends { id: number; positionId?: number }>({
  label,
  columns,
  rows,
}: Readonly<{ label: string; columns: Column<T>[]; rows: T[] }>) {
  const id = `t-${slug(label)}`;
  return (
    <div className={css.scroll}>
      <style dangerouslySetInnerHTML={{ __html: columnCss(id, columns) }} />
      <table id={id} aria-label={label} className={`tbl ${css.table}`}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.header} scope="col">
                {c.title ? <abbr title={c.title}>{c.header}</abbr> : c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={row.positionId ? POSITION_CLASS[row.positionId] : undefined}>
              {columns.map((c, i) => (
                // Index keys: the columns never change order, and a key is written into the page for every cell.
                <td key={i}>{c.cell(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
