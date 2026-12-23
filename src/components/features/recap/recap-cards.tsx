// A recap's story cards (saved recap version 2), in the Matchday look: a strip
// of key figures, the captaincy with its big number and the captain's shirt,
// players as shirts with ownership bars, results as two shirts and a score,
// transfers with their rise or fall and runs, and short notes. Server
// components with no hooks: they ship no client JavaScript. Every recap page
// repeats them, so decorative pieces are plain spans with aria-hidden. Every
// word and figure of a card is rendered as the recap gives it.

import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { Shirt } from "@/components/common/shirt";
import {
  cardTitle,
  formatCount,
  formatNumbersInText,
  formatPercent,
  runCaption,
  type RunKind,
} from "@/lib/recap/cards";
import type { RecapEntities, RecapPlayer } from "@/lib/recap-pages";
import type { PublishedCard } from "@/lib/recaps";
import { cn } from "@/lib/utils";
import styles from "./recap.module.css";

type Heading = "h2" | "h3";
type CardOf<T extends PublishedCard["type"]> = Extract<PublishedCard, { type: T }>;
interface CardProps<T extends PublishedCard["type"]> {
  card: CardOf<T>;
  id: string;
  heading: Heading;
  entities: RecapEntities;
  className?: string;
}

const CARD = "panel flex min-w-0 flex-col gap-3.5 p-[18px] md:p-6";
const TEXT = "text-[15.5px] leading-normal text-fg2";
const NOTE = "text-sm text-subtle";
const NAME = "font-[650] underline-offset-[3px] hover:underline";

const posClass = (player: RecapPlayer | undefined) => (player?.position ? `pos-${player.position}` : undefined);

/** "16 pts" with the unit in words for screen readers. */
function Points({ points, className }: { points: number; className?: string }) {
  return (
    <span className={cn("font-extrabold tracking-[-0.03em] whitespace-nowrap", className)}>
      {formatCount(points)} <abbr title="points" className="no-underline">pts</abbr>
    </span>
  );
}

/** A small shirt on the position's tint, for a player the snapshot knows. */
function Tile({ player }: { player: RecapPlayer | undefined }) {
  if (!player) return null;
  return (
    <span className={cn("shirt-tile", posClass(player))}>
      <Shirt club={player.team} />
    </span>
  );
}

/** A player's name, linked to their page, with their club's short name when the snapshot knows them. */
function PlayerName({ name, player }: { name: string; player: RecapPlayer | undefined }) {
  if (!player) return <span className="font-[650]">{name}</span>;
  return (
    <>
      <Link href={player.path} prefetch={false} className={NAME}>
        {name}
      </Link>{" "}
      <span className={NOTE}>{player.team}</span>
    </>
  );
}

function CardText({ text }: { text?: string }) {
  return text?.trim() ? <p className={TEXT}>{formatNumbersInText(text.trim())}</p> : null;
}

/** An ownership bar in the player's position colour, with its figure in words beside it. */
function Owned({ ownership, player }: { ownership: number; player: RecapPlayer | undefined }) {
  return (
    <span className={cn("flex items-center gap-2.5", posClass(player))}>
      <span className="bar min-w-0 flex-1" aria-hidden>
        <span style={{ width: `${Math.min(100, Math.max(1.5, ownership))}%` }} />
      </span>
      <span className={cn(NOTE, "whitespace-nowrap")}>owned by {formatPercent(ownership)}</span>
    </span>
  );
}

function NumbersCard({ card, id, heading: H, className }: CardProps<"numbers">) {
  return (
    <section aria-labelledby={id} className={cn("panel min-w-0 px-[18px] py-4 md:px-7 md:py-5", className)}>
      <H id={id} className="sr-only">
        {cardTitle(card)}
      </H>
      <dl className={styles.figures} style={{ "--n": card.items.length } as CSSProperties}>
        {card.items.map((item, i) => (
          <div key={i} className="flex flex-col-reverse justify-end">
            <dt className="text-sm text-subtle first-letter:uppercase">{item.label}</dt>
            <dd className="text-[29px] leading-[1.1] font-[850] tracking-[-0.04em] md:text-[38px]">
              {formatNumbersInText(item.value)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function CaptaincyCard({ card, id, heading: H, entities, className }: CardProps<"captaincy">) {
  const player = entities.players[card.ref];
  return (
    <section
      aria-labelledby={id}
      className={cn("panel grid min-w-0 gap-4 p-[18px] md:gap-6 md:p-6", player && "sm:grid-cols-[minmax(0,1fr)_200px]", className)}
    >
      <div className="flex min-w-0 flex-col gap-3.5">
        <H id={id} className="kicker">
          {cardTitle(card)}
        </H>
        <div className="flex items-end gap-4">
          <p className="text-[64px] leading-[0.9] font-[850] tracking-[-0.05em] md:text-[84px]">
            {formatCount(card.points)}
            <span className="sr-only"> points</span>
          </p>
          <div className="flex min-w-0 flex-1 flex-col gap-1 pb-0.5">
            <span className="text-[19px] leading-tight">
              <PlayerName name={card.player} player={player} />
            </span>
            {card.ownership === undefined ? (
              <span className={NOTE} aria-hidden>
                pts
              </span>
            ) : (
              <span className={cn("flex max-w-[300px] flex-col gap-1.5", posClass(player))}>
                <span className={NOTE}>
                  <span aria-hidden>pts · </span>owned by {formatPercent(card.ownership)}
                </span>
                <span className="bar" aria-hidden>
                  <span style={{ width: `${Math.min(100, Math.max(1.5, card.ownership))}%` }} />
                </span>
              </span>
            )}
          </div>
        </div>
        {card.badge && (
          <p>
            <span className="pill">{formatNumbersInText(card.badge)}</span>
          </p>
        )}
        <CardText text={card.text} />
        {card.tiles && card.tiles.length > 0 && (
          <dl className="mt-auto grid grid-cols-[repeat(auto-fit,minmax(96px,1fr))] gap-2.5">
            {card.tiles.map((tile, i) => (
              <div key={i} className="well flex flex-col-reverse justify-end px-3.5 py-3">
                <dt className="text-[13px] leading-snug text-subtle md:text-sm">
                  {tile.player && <span className="font-[650] text-fg">{tile.player} </span>}
                  {tile.label}
                </dt>
                <dd className="text-[26px] leading-[1.15] font-extrabold tracking-[-0.04em]">{formatNumbersInText(tile.value)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      {player && (
        // The captain's shirt: decoration, named in the text beside it.
        <div className={cn(styles.armband, posClass(player), "max-sm:order-first")} aria-hidden>
          <Shirt club={player.team} size={128} />
          <span>C</span>
        </div>
      )}
    </section>
  );
}

function PlayersCard({ card, id, heading: H, entities, className }: CardProps<"players">) {
  return (
    <section aria-labelledby={id} className={cn(CARD, className)}>
      <H id={id} className="kicker">
        {cardTitle(card)}
      </H>
      <ul className="flex flex-col">
        {card.players.map((p) => {
          const player = entities.players[p.ref];
          return (
            <li key={p.ref} className="flex items-start gap-3 border-t border-row-line py-3 first:border-t-0 first:pt-0 last:pb-0">
              <Tile player={player} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0">
                    <PlayerName name={p.player} player={player} />
                  </span>
                  <Points points={p.points} className="text-xl" />
                </div>
                {p.detail && <p className={NOTE}>{formatNumbersInText(p.detail)}</p>}
                {p.ownership !== undefined && <Owned ownership={p.ownership} player={player} />}
              </div>
            </li>
          );
        })}
      </ul>
      <CardText text={card.text} />
    </section>
  );
}

function Club({ name, entities, big }: { name: string; entities: RecapEntities; big: boolean }) {
  const club = entities.clubs[name];
  return (
    <span className="flex min-w-0 flex-col items-center gap-1.5 text-center text-[15px] leading-tight font-[650] text-balance">
      {club && <Shirt club={club.short} size={big ? 46 : 34} />}
      {name}
    </span>
  );
}

function MatchesCard({ card, id, heading: H, entities, className }: CardProps<"matches">) {
  const big = card.matches.length === 1;
  return (
    <section aria-labelledby={id} className={cn(CARD, className)}>
      <H id={id} className="kicker">
        {cardTitle(card)}
      </H>
      <ul className="flex flex-col gap-2.5">
        {card.matches.map((m, i) => (
          <li key={i} className={cn("well grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4", big ? "py-4" : "py-3")}>
            <Club name={m.home} entities={entities} big={big} />
            <span className={cn("font-[850] tracking-[-0.04em] whitespace-nowrap", big ? "text-[36px]" : "text-[26px]")}>
              {m.score.replace("-", "–")}
            </span>
            <Club name={m.away} entities={entities} big={big} />
          </li>
        ))}
      </ul>
      <CardText text={card.text} />
    </section>
  );
}

/** The run as blocks (see recap.module.css); the caption beside it says it in words. */
function RunBlocks({ kind, gameweeks }: { kind: RunKind; gameweeks: number }) {
  return (
    <span aria-hidden className={styles.run} data-kind={kind}>
      {Array.from({ length: Math.min(gameweeks, 10) }, (_, i) => (
        <span key={i} />
      ))}
    </span>
  );
}

function TransfersCard({ card, id, heading: H, entities, className }: CardProps<"transfers">) {
  return (
    <section aria-labelledby={id} className={cn(CARD, className)}>
      <H id={id} className="kicker">
        {cardTitle(card)}
      </H>
      <ul className="flex flex-col gap-2.5">
        {card.moves.map((m) => {
          const player = entities.players[m.ref];
          const facts: ReactNode[] = [];
          if (m.points !== undefined) facts.push(<Points points={m.points} className="text-fg" />);
          if (m.minutes !== undefined) {
            facts.push(
              <span className="font-extrabold tracking-[-0.03em] whitespace-nowrap text-fg">
                {formatCount(m.minutes)} <abbr title="minutes" className="no-underline">mins</abbr>
              </span>,
            );
          }
          if (m.run) {
            facts.push(
              <span>
                <RunBlocks kind={m.run.kind} gameweeks={m.run.gameweeks} /> {runCaption(m.run.kind, m.run.gameweeks)}
              </span>,
            );
          }
          if (m.detail) facts.push(<span>{formatNumbersInText(m.detail)}</span>);
          return (
            <li key={m.ref} className="well flex items-start gap-3 p-3">
              <Tile player={player} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="min-w-0">
                    <PlayerName name={m.player} player={player} />
                  </span>
                  <span className={cn("text-[15px] font-[750] whitespace-nowrap", m.direction === "in" ? "text-brand" : "text-danger")}>
                    <span aria-hidden>{m.direction === "in" ? "▲" : "▼"} </span>
                    {formatCount(m.netTransfers)} <span className="font-medium">net transfers {m.direction}</span>
                  </span>
                </div>
                {facts.length > 0 && (
                  <p className={cn(NOTE, "flex flex-wrap items-baseline gap-x-3.5 gap-y-0.5")}>
                    {facts.map((fact, i) => (
                      <span key={i} className="contents">
                        {fact}
                      </span>
                    ))}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <CardText text={card.text} />
    </section>
  );
}

function NotesCard({ card, id, heading: H, entities, className }: CardProps<"notes">) {
  return (
    <section aria-labelledby={id} className={cn(CARD, className)}>
      <H id={id} className="kicker">
        {cardTitle(card)}
      </H>
      <ul className="flex flex-col">
        {card.items.map((n, i) => {
          const line = formatNumbersInText(n.text.trim());
          const startsWithName = n.player && line.toLowerCase().startsWith(n.player.toLowerCase());
          const player = n.ref ? entities.players[n.ref] : undefined;
          return (
            <li
              key={i}
              className={cn(TEXT, "flex items-center gap-3 border-t border-row-line py-2.5 first:border-t-0 first:pt-0 last:pb-0")}
            >
              <Tile player={player} />
              <span className="min-w-0 flex-1">
                {n.player && !startsWithName && (
                  <span className="text-fg">
                    <PlayerName name={n.player} player={player} />{" "}
                  </span>
                )}
                {line}
              </span>
              {n.points !== undefined && <Points points={n.points} className="text-[17px] text-fg" />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function OneCard({ card, ...props }: { card: PublishedCard; id: string; heading: Heading; entities: RecapEntities; className?: string }) {
  switch (card.type) {
    case "numbers":
      return <NumbersCard card={card} {...props} />;
    case "captaincy":
      return <CaptaincyCard card={card} {...props} />;
    case "players":
      return <PlayersCard card={card} {...props} />;
    case "matches":
      return <MatchesCard card={card} {...props} />;
    case "transfers":
      return <TransfersCard card={card} {...props} />;
    case "notes":
      return <NotesCard card={card} {...props} />;
  }
}

const WIDE: ReadonlySet<PublishedCard["type"]> = new Set(["numbers", "captaincy"]);

/**
 * Which cards span both columns: the figure strip and the captaincy always,
 * and the last of an odd run of the others between them, so no row is left
 * with a hole.
 */
export function wideCards(types: readonly PublishedCard["type"][]): boolean[] {
  const wide = types.map((type) => WIDE.has(type));
  let run = 0;
  for (let i = 0; i <= types.length; i++) {
    if (i < types.length && !wide[i]) {
      run++;
      continue;
    }
    if (run % 2 === 1) wide[i - 1] = true;
    run = 0;
  }
  return wide;
}

/**
 * The cards in order, two across on wide screens. `heading` is the level of
 * each card's title: h2 on the recap page (under the headline's h1), h3
 * inside another section.
 *
 * With `overlap`, a figure strip that opens the recap is lifted onto the
 * page band above it (render the cards straight after the band). `aside` is
 * a column beside the cards on wide screens (the gameweek's numbers), under
 * them on narrow ones.
 */
export default function RecapCards({
  cards,
  entities,
  heading = "h2",
  idPrefix = "recap-card",
  footer,
  className,
  overlap = false,
  aside,
}: {
  cards: readonly PublishedCard[];
  entities: RecapEntities;
  heading?: Heading;
  idPrefix?: string;
  /** A small line under the cards: who wrote the recap and how it was checked. */
  footer?: string;
  className?: string;
  overlap?: boolean;
  aside?: ReactNode;
}) {
  const lead = cards[0]?.type === "numbers" ? 1 : 0;
  const wide = wideCards(cards.slice(lead).map((c) => c.type));
  const props = (i: number) => ({ id: `${idPrefix}-${i + 1}`, heading, entities });
  return (
    <div className={cn("flex flex-col gap-3 md:gap-[18px]", className)}>
      {lead === 1 && (
        <div className={overlap ? styles.strip : undefined}>
          <OneCard card={cards[0]} {...props(0)} />
        </div>
      )}
      <div className={cn("grid items-start gap-3 md:gap-[18px]", aside ? "lg:grid-cols-[minmax(0,1fr)_320px]" : undefined)}>
        <div className="flex min-w-0 flex-col gap-3 md:gap-[18px]">
          <div className="grid gap-3 md:grid-cols-2 md:gap-[18px]">
            {cards.slice(lead).map((card, i) => (
              <OneCard key={i} card={card} {...props(i + lead)} className={wide[i] ? "md:col-span-2" : undefined} />
            ))}
          </div>
          {footer && <p className="px-1 text-sm leading-normal text-subtle md:px-2">{footer}</p>}
        </div>
        {aside}
      </div>
    </div>
  );
}
