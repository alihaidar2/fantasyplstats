// The pictures a link to the site shows in a group chat: one for the site and
// one for each main page that gets shared, drawn at build time by src/lib/og.tsx
// (src/app/share/[image]/route.tsx) in the site's own style. Their words never
// go out of date, because chats keep a picture for weeks. Pure data; relative
// imports, not `@/`, so the Vitest tests can import it.
//
// Never one per player, match or club: hundreds of pictures were measured at
// 53 MB, and the host's limit for the whole site is 250 MB.

import { PATHS, SITE_OG_IMAGE } from "./site";

export interface ShareImage {
  /** Short enough for two lines of the picture. */
  title: string;
  /** One line under the title. */
  line: string;
}

export const SHARE_IMAGES = {
  briefing: { title: "FPL deadline briefing", line: "What to check before you confirm your team." },
  fixtures: { title: "FPL fixture difficulty", line: "Every club's matches, gameweek by gameweek." },
  doubles: { title: "FPL doubles and blanks", line: "Which clubs play twice, and which don't play." },
  players: { title: "FPL player stats", line: "Points, price, form and expected goals for everyone." },
  prices: { title: "FPL price changes", line: "Who has gone up and who has gone down." },
  injuries: { title: "FPL injuries and bans", line: "Who is out, who is doubtful and what FPL says." },
  live: { title: "FPL live points", line: "Scores and provisional bonus for every match." },
  recaps: { title: "FPL weekly recaps", line: "What happened, in a few short cards." },
  experts: { title: "What FPL experts do", line: "Their transfers, captains and chips, each gameweek." },
  planner: { title: "FPL transfer planner", line: "Your squad, your transfers and what each one costs." },
  captain: { title: "FPL captain comparison", line: "The options in your own squad, side by side." },
  compare: { title: "Compare FPL players", line: "Two to four players, with the better figure marked." },
  rivals: { title: "Mini-league hub", line: "The title race, head to heads and what your rivals own." },
  chips: { title: "FPL chip planner", line: "What each chip is worth to your own squad." },
  season: { title: "Your FPL season", line: "Where your points were won and lost." },
} as const satisfies Record<string, ShareImage>;

export type ShareImageId = keyof typeof SHARE_IMAGES;

export const SHARE_IMAGE_IDS = Object.keys(SHARE_IMAGES) as ShareImageId[];

/** Which picture a part of the site uses. A page takes the longest address here that its own starts with. */
const PICTURE_OF: readonly (readonly [prefix: string, id: ShareImageId])[] = [
  [PATHS.briefing, "briefing"],
  [PATHS.fixtures, "fixtures"],
  [PATHS.schedule, "doubles"],
  [PATHS.players, "players"],
  [PATHS.projections, "players"],
  [PATHS.prices, "prices"],
  [PATHS.availability, "injuries"],
  [PATHS.suspensions, "injuries"],
  [PATHS.live, "live"],
  [PATHS.recaps, "recaps"],
  [PATHS.creators, "experts"],
  [PATHS.planner, "planner"],
  [PATHS.captain, "captain"],
  [PATHS.compare, "compare"],
  [PATHS.rivals, "rivals"],
  [PATHS.chips, "chips"],
  [PATHS.season, "season"],
];

/** The Open Graph image of a page, from its path: its own part's picture, or the site's. */
export function shareImageFor(path: string) {
  let best: readonly [string, ShareImageId] | undefined;
  for (const entry of PICTURE_OF) {
    if (path.startsWith(entry[0]) && entry[0].length > (best?.[0].length ?? 0)) best = entry;
  }
  if (!best) return SITE_OG_IMAGE;
  const { title } = SHARE_IMAGES[best[1]];
  return { ...SITE_OG_IMAGE, url: `/share/${best[1]}.png`, alt: title };
}
