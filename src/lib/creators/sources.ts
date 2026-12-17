// FPL creators whose free podcast feeds reveal their team before the deadline,
// and how to spot their team episodes. Only public podcast RSS feeds: paid
// sites' reveals and YouTube are out of scope (their terms forbid it).
//
// No Next.js, React or `@/` imports, so a script or an Azure Function can reuse this.

/**
 * How settled a team episode usually is. "final" episodes (team selection,
 * final thoughts) come out the day before the deadline; "provisional" ones
 * (transfer plans, early reveals) can change. The extraction can still mark a
 * call from a "final" episode provisional when the creator says they're undecided.
 */
export type EpisodeKind = "final" | "provisional";

export interface TitlePattern {
  /** Matched case-insensitively against the episode title; `{gw}` is the gameweek number. */
  text: string;
  kind: EpisodeKind;
}

export interface CreatorFeed {
  /** Stable id used in content files, e.g. "fpl-general". */
  id: string;
  name: string;
  /** How hosts refer to this creator in the episode, to tell co-hosts apart. */
  spokenAs: string[];
  /** Public podcast RSS feed. */
  feedUrl: string;
  titlePatterns: TitlePattern[];
  /** FPL entry id for the current season, when public. Entry ids change every season. */
  fplEntryId?: number;
}

export const FFS_FEED = "https://feeds.megaphone.fm/BLU3712102693";
export const FPL_WIRE_FEED = "https://feeds.megaphone.fm/BLU9598812574";

export const CREATORS: readonly CreatorFeed[] = [
  {
    id: "fpl-general",
    name: "FPL General",
    spokenAs: ["FPL General", "Mark", "the General"],
    feedUrl: FFS_FEED,
    titlePatterns: [{ text: "GW{gw}: FPL General's Team Reveal", kind: "provisional" }],
    fplEntryId: 176749,
  },
  {
    id: "tom-freeman",
    name: "Tom Freeman",
    spokenAs: ["Tom", "Tom Freeman"],
    feedUrl: FFS_FEED,
    titlePatterns: [{ text: "GW{gw}: FPL Expert Team Reveal", kind: "provisional" }],
    fplEntryId: 22728,
  },
  {
    id: "joe-lepper",
    name: "Joe Lepper",
    spokenAs: ["Joe", "Joe Lepper"],
    feedUrl: FFS_FEED,
    titlePatterns: [{ text: "GW{gw}: FPL Expert Team Reveal", kind: "provisional" }],
    fplEntryId: 10719,
  },
  {
    id: "fpl-harry",
    name: "FPL Harry",
    spokenAs: ["Harry", "FPL Harry"],
    feedUrl: FFS_FEED,
    titlePatterns: [{ text: "GW{gw}: FPL Watchlist", kind: "provisional" }],
    fplEntryId: 3054,
  },
  {
    id: "pras",
    name: "Pras",
    spokenAs: ["Pras"],
    feedUrl: FPL_WIRE_FEED,
    titlePatterns: [{ text: "Pras' Gameweek {gw} Team Selection", kind: "final" }],
    fplEntryId: 3315,
  },
  {
    id: "lateriser",
    name: "Lateriser",
    spokenAs: ["Lateriser", "Pranil"],
    feedUrl: FPL_WIRE_FEED,
    titlePatterns: [{ text: "Lateriser's Gameweek {gw} Team Selection", kind: "final" }],
  },
  {
    id: "zophar",
    name: "Zophar",
    spokenAs: ["Zophar"],
    feedUrl: FPL_WIRE_FEED,
    titlePatterns: [{ text: "Zophar's Gameweek {gw} Team Selection", kind: "final" }],
    fplEntryId: 2177,
  },
  {
    id: "ltfpl-andy",
    name: "Let's Talk FPL (Andy)",
    spokenAs: ["Andy"],
    feedUrl: "https://feeds.megaphone.fm/COMG4898871165",
    titlePatterns: [
      { text: "My FPL Team for GW{gw}", kind: "final" },
      { text: "GW{gw} Final Thoughts", kind: "final" },
    ],
    fplEntryId: 41,
  },
  {
    id: "fpl-focal",
    name: "FPL Focal",
    spokenAs: ["Oscar", "Focal"],
    feedUrl: "https://feeds.megaphone.fm/BLU8570913833",
    titlePatterns: [
      { text: "GW{gw} TEAM SELECTION", kind: "final" },
      { text: "GW{gw} TRANSFER PLANS", kind: "provisional" },
    ],
  },
  {
    id: "fpl-raptor",
    name: "FPL Raptor",
    spokenAs: ["Ross", "Raptor"],
    feedUrl: "https://feeds.megaphone.fm/COMG8319298159",
    titlePatterns: [
      { text: "GW{gw} FINAL DECISIONS", kind: "final" },
      { text: "GW{gw} TEAM SELECTION", kind: "final" },
      { text: "GW{gw} TRANSFER PLANS", kind: "provisional" },
    ],
  },
];

/** The pattern an episode title matches for `gameweek`, if any ("GW1" never matches "GW15"). */
export function matchTitle(creator: CreatorFeed, title: string, gameweek: number): TitlePattern | null {
  const t = title.toLowerCase();
  for (const pattern of creator.titlePatterns) {
    const wanted = pattern.text.replaceAll("{gw}", String(gameweek)).toLowerCase();
    let from = 0;
    for (;;) {
      const at = t.indexOf(wanted, from);
      if (at < 0) break;
      // The gameweek number must not run on into another digit: "gw1 team" vs "gw15 team".
      const gwAt = pattern.text.toLowerCase().indexOf("{gw}");
      const after = at + gwAt + String(gameweek).length;
      const runsOn = gwAt >= 0 && /\d/.test(t.charAt(after)) && !/\d/.test(wanted.charAt(gwAt + String(gameweek).length));
      if (!runsOn) return pattern;
      from = at + 1;
    }
  }
  return null;
}

export function creatorById(id: string): CreatorFeed | undefined {
  return CREATORS.find((c) => c.id === id);
}
