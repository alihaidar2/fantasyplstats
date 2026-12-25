// Pieces the Creators section's pages share in the Matchday design: a section
// with a talking title, a player's shirt tile, small player chips and the pitch
// in the band. Server components with no hooks. Styles are in creators.css:
// repeated parts carry no classes of their own.

import Link from "next/link";
import type { ReactNode } from "react";
import { Shirt } from "@/components/common/shirt";
import type { PagePlayer } from "@/lib/creator-pages";
import "./creators.css";

/** The `pos-*` class for a player's position: it tints the tile and colours a bar inside. */
export const posClass = (player: Pick<PagePlayer, "pos">) => (player.pos ? `pos-${player.pos}` : undefined);

/** A player's shirt on a tile. Put it inside a `pos-*` element for the position's tint. */
export function Tile({ player, size }: { player: Pick<PagePlayer, "club">; size?: number }) {
  return (
    <span className="shirt-tile">
      <Shirt club={player.club ?? ""} size={size} />
    </span>
  );
}

/** A player's name, linked to their page when they have one. */
export function Player({ player, className }: { player: PagePlayer; className?: string }) {
  // No className prop at all when there is none: an undefined one is still written into the page's data.
  const props = className ? { className } : null;
  return player.path ? (
    <Link href={player.path} prefetch={false} {...props}>
      {player.name}
    </Link>
  ) : (
    <span {...props}>{player.name}</span>
  );
}

/** A section of the page: its title on the canvas, an optional line under it, then cards. */
export function Sec({ id, title, note, children }: { id: string; title: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="cr-sec">
      <header>
        <h2 id={id} className="sec-title">
          {title}
        </h2>
        {note && <p>{note}</p>}
      </header>
      {children}
    </section>
  );
}

function Chips({ players }: { players: PagePlayer[] }) {
  return (
    <span className="cr-chips">
      {players.map((p, i) => (
        <span key={i}>
          <Shirt club={p.club ?? ""} />
          <Player player={p} />
        </span>
      ))}
    </span>
  );
}

/**
 * Players as small chips, each a shirt and a name; `empty` when there are none.
 * With `first`, a longer list shows that many and keeps the rest behind "and 9
 * more" (a Wildcard changes a dozen players).
 */
export function PlayerChips({ players, empty = "—", first }: { players: PagePlayer[]; empty?: ReactNode; first?: number }) {
  if (players.length === 0) return <span className="cr-mut">{empty}</span>;
  if (!first || players.length <= first + 1) return <Chips players={players} />;
  return (
    <>
      <Chips players={players.slice(0, first)} />
      <details className="cr-rest">
        <summary>{`and ${players.length - first} more`}</summary>
        <Chips players={players.slice(first)} />
      </details>
    </>
  );
}

export interface PitchPlayer extends PagePlayer {
  /** How many of the group own them. */
  count: number;
  captain?: boolean;
  vice?: boolean;
}

function PitchShirt({ player, of, mark }: { player: PitchPlayer; of: number; mark: "captain" | "most captained" }) {
  const body = (
    <>
      <Shirt club={player.club ?? ""} />
      <b>{player.name}</b>
      <small>
        {`${player.club ?? ""} ${player.count}`}
        <span>{` of ${of}`}</span>
      </small>
    </>
  );
  return (
    <li className={posClass(player)}>
      {player.captain && (
        <i>
          C<span className="sr-only">{`: ${mark}`}</span>
        </i>
      )}
      {player.vice && (
        <i data-v="">
          V<span className="sr-only">: vice-captain</span>
        </i>
      )}
      {player.path ? (
        <Link href={player.path} prefetch={false}>
          {body}
        </Link>
      ) : (
        body
      )}
    </li>
  );
}

/**
 * A team as shirts on the pitch, for the band's right-hand slot: the XI by
 * line, then the bench. Under each name is the club and how many of the group
 * own the player. `mark` says what the C disc means.
 */
export function Pitch({
  id,
  title,
  lines,
  bench,
  formation,
  of,
  mark = "captain",
  note,
}: {
  id: string;
  title: string;
  lines: { label: string; players: PitchPlayer[] }[];
  bench: PitchPlayer[];
  formation: string;
  of: number;
  mark?: "captain" | "most captained";
  note?: ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="sr-only">
        {title}
      </h2>
      <div className="cr-pitch" role="group" aria-label={`Starting XI, ${formation}`}>
        {lines.map((line) => (
          <div key={line.label}>
            <h3 className="sr-only">{line.label}</h3>
            <ul>
              {line.players.map((p) => (
                <PitchShirt key={p.name + p.club} player={p} of={of} mark={mark} />
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="cr-bench">
        <h3>Bench</h3>
        <ol>
          {bench.map((p) => (
            <PitchShirt key={p.name + p.club} player={p} of={of} mark={mark} />
          ))}
        </ol>
      </div>
      {note && <p className="cr-pitch-note">{note}</p>}
    </section>
  );
}

/**
 * ▲ or ▼ with its colour, for a figure that rose or fell; nothing for level.
 * `signs` is for a figure written without its own sign: the arrow is then all
 * that says which way it went, so it is said in a word too.
 */
export function Arrow({ sign, signs = false }: { sign: -1 | 0 | 1; signs?: boolean }) {
  if (sign === 0) return null;
  return (
    <>
      <span aria-hidden="true">{sign > 0 ? "▲ " : "▼ "}</span>
      {signs && <span className="sr-only">{sign > 0 ? "plus " : "minus "}</span>}
    </>
  );
}

export const signClass = { [-1]: "cr-dn", 0: "cr-mut", 1: "cr-up" } as const;
