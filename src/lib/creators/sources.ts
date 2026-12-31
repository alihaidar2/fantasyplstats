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
  /** No longer listened to. Calls already published keep their name and page, and the real team is still tracked. */
  retired?: true;
}

export const FFS_FEED = "https://feeds.megaphone.fm/BLU3712102693";
export const FPL_HARRY_FEED = "https://feeds.megaphone.fm/BLU5639728837";
export const FPL_WIRE_FEED = "https://feeds.megaphone.fm/BLU9598812574";

/**
 * The FPL Wire's weekly pod, early in the week: all three hosts talk through
 * their plans, so it stands in until (or when there is no) Team Selection
 * episode of their own. Always provisional.
 */
const WIRE_POD: TitlePattern = { text: "Gameweek {gw} Pod", kind: "provisional" };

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
    retired: true,
  },
  {
    id: "fpl-harry",
    name: "FPL Harry",
    spokenAs: ["Harry", "FPL Harry"],
    // His own solo show, not Scout's Watchlist (a player watchlist with co-hosts).
    feedUrl: FPL_HARRY_FEED,
    titlePatterns: [
      { text: "MY FPL GW{gw} TEAM SELECTION", kind: "final" },
      { text: "MY FPL GW{gw} TRANSFER PLANS", kind: "provisional" },
    ],
    fplEntryId: 3054,
  },
  {
    id: "fpl-chai",
    name: "FPL Chai",
    spokenAs: ["Chai", "FPL Chai"],
    // Out early in the week, with a co-host who shares their own team too.
    feedUrl: FFS_FEED,
    titlePatterns: [
      { text: "GW{gw}: FPL Chai's Team Reveal", kind: "provisional" },
      { text: "GW{gw}: FPL Chai's Team Selection", kind: "provisional" },
      { text: "GW{gw}: FPL Chai's Transfer Plans", kind: "provisional" },
    ],
    fplEntryId: 2157,
  },
  {
    id: "pras",
    name: "Pras",
    spokenAs: ["Pras"],
    feedUrl: FPL_WIRE_FEED,
    titlePatterns: [{ text: "Pras' Gameweek {gw} Team Selection", kind: "final" }, WIRE_POD],
    fplEntryId: 3315,
  },
  {
    id: "lateriser",
    name: "Lateriser",
    spokenAs: ["Lateriser", "Pranil"],
    feedUrl: FPL_WIRE_FEED,
    titlePatterns: [{ text: "Lateriser's Gameweek {gw} Team Selection", kind: "final" }, WIRE_POD],
    fplEntryId: 6816,
  },
  {
    id: "zophar",
    name: "Zophar",
    spokenAs: ["Zophar"],
    feedUrl: FPL_WIRE_FEED,
    titlePatterns: [
      { text: "Zophar Gameweek {gw} Team Selection", kind: "final" },
      { text: "Zophar's Gameweek {gw} Team Selection", kind: "final" },
      WIRE_POD,
    ],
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

/** The creators whose podcasts are read for the next gameweek. */
export const ACTIVE_CREATORS: readonly CreatorFeed[] = CREATORS.filter((c) => !c.retired);

/** The pattern an episode title matches for `gameweek`, if any ("GW1" never matches "GW15"). */
export function matchTitle(creator: CreatorFeed, title: string, gameweek: number): TitlePattern | null {
  for (const pattern of creator.titlePatterns) {
    const source = pattern.text
      .split("{gw}")
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join(`${gameweek}(?!\\d)`);
    if (new RegExp(source, "i").test(title)) return pattern;
  }
  return null;
}

export function creatorById(id: string): CreatorFeed | undefined {
  return CREATORS.find((c) => c.id === id);
}
