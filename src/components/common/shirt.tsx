import type { CSSProperties } from "react";
import { kitId } from "@/lib/shirts";

/** Where the sprite is served (src/app/shirts.svg/route.ts). */
const SPRITE = "/shirts.svg";

/**
 * A club's generic shirt, by its FPL short name ("ARS"). Decoration only: it is
 * hidden from screen readers, so keep the club's name or code beside it (two
 * plain shirts can still look alike). The drawing lives in one shared file,
 * /shirts.svg, so a shirt costs a page about 60 bytes however many it shows:
 *
 *   <span className="shirt-tile"><Shirt club={player.teamShort} /></span>
 *   <Shirt club="NEW" size={84} />
 *
 * The size comes from CSS: the shirt is as wide as `--shirt` (28 px unless a
 * container sets it; the height follows, 48:46). A list sets `--shirt` once on
 * its container (`[--shirt:30px]`, or in its stylesheet; `shirt-tile-sm` is
 * the 34 px tile with a 24 px shirt), so the shirts in it carry no size. Give
 * `size` only to a one-off shirt. Inside a `pos-*` element, `shirt-tile`
 * takes that position's tint. The outline is dark on the light theme and
 * light on the dark one (`.shirt` in globals.css).
 */
export function Shirt({ club, size }: Readonly<{ club: string; size?: number }>) {
  return (
    <svg className="shirt" style={size ? ({ "--shirt": `${size}px` } as CSSProperties) : undefined} aria-hidden>
      <use href={`${SPRITE}#${kitId(club)}`} />
    </svg>
  );
}
