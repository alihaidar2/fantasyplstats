import { kitId } from "@/lib/shirts";

/** Where the sprite is served (src/app/shirts.svg/route.ts). */
const SPRITE = "/shirts.svg";

/**
 * A club's generic shirt, by its FPL short name ("ARS"). Decoration only: it is
 * hidden from screen readers, so keep the club's name or code beside it (two
 * plain shirts can still look alike). The drawing lives in one shared file,
 * /shirts.svg, so a shirt costs a page about 80 bytes however many it shows:
 *
 *   <span className="shirt-tile"><Shirt club={player.teamShort} /></span>
 *   <Shirt club="NEW" size={84} />
 *
 * `size` is the width in px (the height follows, 48:46). Inside a `pos-*`
 * element, `shirt-tile` takes that position's tint. The outline is dark on the
 * light theme and light on the dark one (`.shirt` in globals.css).
 */
export function Shirt({ club, size = 28 }: Readonly<{ club: string; size?: number }>) {
  return (
    <svg className="shirt" width={size} height={Math.round((size * 46) / 48)} aria-hidden>
      <use href={`${SPRITE}#${kitId(club)}`} />
    </svg>
  );
}
