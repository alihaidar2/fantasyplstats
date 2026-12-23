import Link from "next/link";
import type { ReactNode } from "react";
import { AvailabilityFlag } from "@/components/common/availability-flag";
import { Shirt } from "@/components/common/shirt";
import type { Availability } from "@/lib/fpl/transforms";
import { playerPath } from "@/lib/site";
import { VIEW_LABELS, type View } from "@/lib/stats/opinions";

// Pieces the Second opinions table, cards and band share. No hooks, so they
// render on the server and in the table (a client component). Styles are in
// opinions.module.css, under its `root`.

const CLASSES = { "1": "vw h", "0": "vw m", "-1": "vw l" } as const;

/** A source's level: filled for high, a quiet fill for middle, an outline for low. `children` is its figure; without one the level's name is shown. */
export function ViewChip({ view, children }: Readonly<{ view: View; children?: ReactNode }>) {
  if (view === null) return <span className="vw n">{children ?? "None"}</span>;
  const label = VIEW_LABELS[`${view}`];
  return (
    <span className={CLASSES[`${view}`]}>
      {children ?? label}
      {children && <span className="sr-only">, {label.toLowerCase()}</span>}
    </span>
  );
}

/** A player as the page shows one: shirt, name, a second line and FPL's flag. The position's class goes on an ancestor. */
export function OpinionPlayerName({
  code,
  name,
  club,
  availability,
  note,
}: Readonly<{ code: number; name: string; club: string; availability: Availability | null; note: ReactNode }>) {
  return (
    <span className="pn">
      <span className="shirt-tile">
        <Shirt club={club} />
      </span>
      <span>
        <Link href={playerPath({ code })} prefetch={false}>
          {name}
        </Link>
        <small>{note}</small>
      </span>
      <AvailabilityFlag availability={availability} />
    </span>
  );
}
