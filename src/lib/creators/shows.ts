// The names of the podcasts the calls are read from, as each feed's own
// <title> gives them. Kept apart from sources.ts because several creators
// share a feed. A feed without a line here still works: pages then link to it
// without naming the show.

import { FFS_FEED, FPL_HARRY_FEED, FPL_WIRE_FEED } from "./sources";

const SHOWS: Readonly<Record<string, string>> = {
  [FFS_FEED]: "Fantasy Football Scout",
  [FPL_WIRE_FEED]: "The FPL Wire",
  [FPL_HARRY_FEED]: "FPL Harry",
  "https://feeds.megaphone.fm/COMG4898871165": "Let's Talk FPL",
  "https://feeds.megaphone.fm/BLU8570913833": "FPL Focal",
  "https://feeds.megaphone.fm/COMG8319298159": "FPL Raptor",
};

export function showName(feedUrl: string): string | null {
  return SHOWS[feedUrl] ?? null;
}
