import { describe, expect, it } from "vitest";
import {
  CREATORS,
  bestEpisode,
  callsToText,
  captureWindow,
  creatorCallsFileSchema,
  creatorCallsPath,
  decodeXmlText,
  directAudioUrl,
  creatorById,
  matchTitle,
  mergeCall,
  sharedQuoteConflicts,
  parseFeed,
  teamEpisodes,
  type CreatorCall,
  type CreatorFeed,
} from "../src/lib/creators";
import { checkSubmission, checkTables, extractCall, SUBMIT_TOOL, type SubmittedCalls } from "../src/lib/creators/extract";
import { scriptedModel } from "../src/lib/recap/model";

const creator: CreatorFeed = {
  id: "test-creator",
  name: "Test Creator",
  spokenAs: ["Sam"],
  feedUrl: "https://feeds.example.com/test",
  titlePatterns: [
    { text: "My FPL Team for GW{gw}", kind: "final" },
    { text: "GW{gw} TRANSFER PLANS", kind: "provisional" },
  ],
};

describe("matchTitle", () => {
  it("matches the gameweek, ignoring case", () => {
    expect(matchTitle(creator, "Sam's my fpl team for gw16 🔥", 16)?.kind).toBe("final");
    expect(matchTitle(creator, "FPL GW16 TRANSFER PLANS ✅", 16)?.kind).toBe("provisional");
  });

  it("never mistakes GW1 for GW15", () => {
    expect(matchTitle(creator, "My FPL Team for GW15", 1)).toBeNull();
    expect(matchTitle(creator, "My FPL Team for GW15", 15)).not.toBeNull();
    expect(matchTitle(creator, "GW15 TRANSFER PLANS", 1)).toBeNull();
    expect(matchTitle(creator, "My FPL Team for GW1!", 1)).not.toBeNull();
  });

  it("falls back to the FPL Wire's weekly pod for its three hosts, as provisional", () => {
    const pod = "Gameweek 16 Pod | The FPL Wire | Fantasy Premier League Tips 2026/27";
    for (const id of ["pras", "lateriser", "zophar"]) {
      expect(matchTitle(creatorById(id)!, pod, 16), id).toMatchObject({ kind: "provisional" });
      expect(matchTitle(creatorById(id)!, pod, 1), id).toBeNull();
    }
    expect(matchTitle(creatorById("pras")!, "Pras' Gameweek 16 Team Selection |The FPL Wire", 16)).toMatchObject({ kind: "final" });
    expect(matchTitle(creatorById("fpl-general")!, pod, 16)).toBeNull();
  });
});

// Real 2026/27 titles from the feeds, checked in December 2026.
describe("FPL Chai's and FPL Harry's episodes", () => {
  const CHAI: [number, string][] = [
    [17, "GW17: FPL Chai's Team Reveal | Captain Success! 🔥"],
    [16, "GW16: FPL Chai's Team Reveal | 1 Transfer Made! ♻️"],
    [11, "GW11: FPL Chai's Transfer Plans | Haaland Captain?"],
    [3, "GW3: FPL Chai's Team Selection | Best Wildcard Picks!"],
    [1, "GW1: FPL Chai's Team Selection | No Fernandes!"],
  ];
  const HARRY: [number, string, "final" | "provisional"][] = [
    [16, "MY FPL GW16 TEAM SELECTION 📝 BENCHING DECISIONS... 🪑 | Fantasy Premier League 2026/27", "final"],
    [12, "2 TRANSFERS INCOMING? ⏳👀 MY FPL GW12 TEAM SELECTION! 📱 | Fantasy Premier League 2026/27", "final"],
    [1, "MY FPL GW1 TEAM SELECTION! 💥 LOCK IT IN? 🔒 5X TOP 10K FINISHES 🏆 | Fantasy Premier League 2026/27", "final"],
    [17, "MY FPL GW17 TRANSFER PLANS! 📝 4 TRANSFERS AVAILABLE OR FREE HIT? 🤔 | Fantasy Premier League 2026/27", "provisional"],
    [11, "TIME TO SELL PALMER? 🥶 BUT TO WHO? 📝 MY FPL GW11 TRANSFER PLANS | Fantasy Premier League 2026/27", "provisional"],
  ];
  const chai = creatorById("fpl-chai")!;
  const harry = creatorById("fpl-harry")!;
  /** The gameweeks (1 to 38) a title matches for a creator. */
  const matched = (c: CreatorFeed, title: string) =>
    Array.from({ length: 38 }, (_, i) => i + 1).filter((gw) => matchTitle(c, title, gw));

  it("match only their own gameweek, with the right kind", () => {
    for (const [gw, title] of CHAI) {
      expect(matched(chai, title), title).toEqual([gw]);
      expect(matchTitle(chai, title, gw)?.kind, title).toBe("provisional");
    }
    for (const [gw, title, kind] of HARRY) {
      expect(matched(harry, title), title).toEqual([gw]);
      expect(matchTitle(harry, title, gw)?.kind, title).toBe(kind);
    }
  });

  it("aren't mixed up with the other shows on Scout's feed", () => {
    const others = [
      "GW16: FPL General's Team Reveal | Transfer out Jackson? 🤔",
      "GW16: FPL Expert Team Reveal | Best Differentials 🔥",
      "GW16: FPL Final Thoughts | Best Van Hecke Replacements!",
      "GW16: The FPL Watchlist | Palmer, Jackson & Calafiori 🔎",
      "GW16: The FPL Scoutcast | Free Hit Draft!",
    ];
    for (const title of others) expect(matchTitle(chai, title, 16), title).toBeNull();
    const shared = CREATORS.filter((c) => c.feedUrl === chai.feedUrl && c.id !== chai.id);
    expect(shared.length).toBeGreaterThan(0);
    for (const c of shared) for (const [gw, title] of CHAI) expect(matchTitle(c, title, gw), `${c.id}: ${title}`).toBeNull();
  });

  it("leave out Harry's previews, targets and guides", () => {
    for (const title of [
      "MY FPL GW16 TRANSFER TARGETS! ♻️ BARNES OUT? ❌ PALMER IN? ✅ | Fantasy Premier League 2026/27",
      "DCL or THIAGO for JACKSON? ⚽️ 🎯 FPL GAMEWEEK 16 PREVIEW! 🔮 | Fantasy Premier League 2026/27",
      "40 PLAYER BENCHING RANKING! 🪑 FPL GW16 COMPLETE GUIDE ⁉️ | Fantasy Premier League 2026/27",
    ]) {
      expect(matchTitle(harry, title, 16), title).toBeNull();
    }
  });
});

const FEED = `<?xml version="1.0"?><rss><channel><title>Show</title>
<item><title>My FPL Team for GW16 &amp; Final Thoughts</title><guid>ep-3</guid>
<pubDate>Fri, 18 Dec 2026 20:00:00 -0000</pubDate>
<enclosure url="https://www.podtrac.com/pts/redirect.mp3/pdst.fm/e/traffic.megaphone.fm/ABC123.mp3?updated=1" type="audio/mpeg"/>
<itunes:duration>1909</itunes:duration></item>
<item><title><![CDATA[GW16 TRANSFER PLANS]]></title><guid>ep-2</guid>
<pubDate>Mon, 14 Dec 2026 09:00:00 -0000</pubDate>
<enclosure url="https://traffic.megaphone.fm/DEF456.mp3" type="audio/mpeg"/>
<itunes:duration>17:20</itunes:duration></item>
<item><title>My FPL Team for GW15</title><guid>ep-1</guid>
<pubDate>Thu, 10 Dec 2026 18:00:00 -0000</pubDate>
<enclosure url="https://traffic.megaphone.fm/OLD.mp3" type="audio/mpeg"/></item>
<item><title>No date</title></item>
</channel></rss>`;

describe("parseFeed", () => {
  const items = parseFeed(FEED);

  it("reads titles, dates, audio and durations, newest first", () => {
    expect(items.map((i) => i.guid)).toEqual(["ep-3", "ep-2", "ep-1"]);
    expect(items[0].title).toBe("My FPL Team for GW16 & Final Thoughts");
    expect(items[1].title).toBe("GW16 TRANSFER PLANS");
    expect(items[0].durationSeconds).toBe(1909);
    expect(items[1].durationSeconds).toBe(17 * 60 + 20);
  });

  it("decodes entities", () => {
    expect(decodeXmlText("Pras&#39; &quot;GW16&quot; &apos;pod&apos;")).toBe(`Pras' "GW16" 'pod'`);
  });

  it("unwraps analytics redirects to the audio host", () => {
    expect(directAudioUrl(items[0].audioUrl!)).toBe("https://traffic.megaphone.fm/ABC123.mp3?updated=1");
    expect(directAudioUrl("https://traffic.megaphone.fm/DEF456.mp3")).toBe("https://traffic.megaphone.fm/DEF456.mp3");
  });

  it("finds the gameweek's episodes in the window and prefers the final one", () => {
    const window = { from: new Date("2026-12-12T13:30:00Z"), to: new Date("2026-12-19T11:00:00Z") };
    const episodes = teamEpisodes(creator, items, 16, window);
    expect(episodes.map((e) => e.item.guid)).toEqual(["ep-3", "ep-2"]);
    expect(bestEpisode(episodes)?.item.guid).toBe("ep-3");
    // Before the final episode is out, the provisional one is used.
    expect(bestEpisode(teamEpisodes(creator, items.slice(1), 16, window))?.kind).toBe("provisional");
    // Nothing after the deadline counts.
    expect(teamEpisodes(creator, items, 16, { ...window, to: new Date("2026-12-15T00:00:00Z") }).map((e) => e.item.guid)).toEqual(["ep-2"]);
  });
});

describe("captureWindow", () => {
  const events = [
    { id: 15, deadline_time: "2026-12-12T13:30:00Z", is_next: false },
    { id: 16, deadline_time: "2026-12-19T11:00:00Z", is_next: true },
    { id: 17, deadline_time: null, is_next: false },
  ];

  it("defaults to the next deadline, from the previous one", () => {
    expect(captureWindow(events, new Date("2026-12-16T00:00:00Z"))).toEqual({
      gameweek: 16,
      from: new Date("2026-12-12T13:30:00Z"),
      to: new Date("2026-12-19T11:00:00Z"),
    });
  });

  it("takes a gameweek, and returns null without a deadline", () => {
    expect(captureWindow(events, new Date(), 15)?.gameweek).toBe(15);
    expect(captureWindow(events, new Date(), 17)).toBeNull();
  });
});

// A tiny FPL: two Palmers, so a bare "Palmer" is ambiguous.
const tables = checkTables({
  elements: [
    { id: 166, web_name: "N.Jackson", first_name: "Nicolas", second_name: "Jackson", known_name: "", team: 2 },
    { id: 346, web_name: "Calvert-Lewin", first_name: "Dominic", second_name: "Calvert-Lewin", known_name: "", team: 13 },
    { id: 154, web_name: "Palmer", first_name: "Cole", second_name: "Palmer", known_name: "", team: 6 },
    { id: 301, web_name: "Palmer", first_name: "Christian", second_name: "Palmer", known_name: "", team: 12 },
    { id: 411, web_name: "Haaland", first_name: "Erling", second_name: "Haaland", known_name: "", team: 15 },
  ],
  teams: [
    { id: 2, name: "Aston Villa", short_name: "AVL" },
    { id: 6, name: "Chelsea", short_name: "CHE" },
    { id: 12, name: "Ipswich", short_name: "IPS" },
    { id: 13, name: "Leeds", short_name: "LEE" },
    { id: 15, name: "Man City", short_name: "MCI" },
  ],
});

const TRANSCRIPT = [
  "[12:58] Right, my plans for this week.",
  "[13:00] Option 2 is to sell Jackson and buy either Calvalloon",
  "[13:04] or Evan Ilson. I think I'm going Calvalloon.",
  "[13:10] And I'm bringing in Palmer from Chelsea as well.",
  "[14:02] Harland is the captain, obviously.",
].join("\n");

const pick = (player: string, quote: string, club?: string) => ({ player, at: "00:00", quote, ...(club ? { club } : {}) });
const submission = (over: Partial<SubmittedCalls> = {}): SubmittedCalls => ({
  mentioned: true,
  status: "final",
  transfersOut: [pick("Jackson", "is to sell Jackson")],
  transfersIn: [pick("Calvert-Lewin", "buy either Calvalloon or Evan Ilson")],
  captain: pick("Haaland", "Harland is the captain"),
  viceCaptain: null,
  chip: "none",
  notes: "",
  ...over,
});
const ctx = { ...tables, transcript: TRANSCRIPT };

describe("checkSubmission", () => {
  it("resolves players to FPL ids and takes timestamps from the transcript", () => {
    const { errors, call } = checkSubmission(submission(), ctx);
    expect(errors).toEqual([]);
    expect(call?.transfersOut).toEqual([{ id: 166, name: "N.Jackson" }]);
    expect(call?.transfersIn).toEqual([{ id: 346, name: "Calvert-Lewin" }]);
    expect(call?.captain).toEqual({ id: 411, name: "Haaland" });
    // A quote that runs across two lines is found, and dated by the line it starts on.
    expect(call?.evidence.map((e) => e.at)).toEqual(["13:00", "13:00", "14:02"]);
    // The same quote cited for both sides of a move is kept once.
    const shared = pick("Jackson", "is to sell Jackson and buy either Calvalloon");
    const one = checkSubmission(submission({ transfersOut: [shared], transfersIn: [{ ...shared, player: "Calvert-Lewin" }], captain: null }), ctx);
    expect(one.call?.evidence).toHaveLength(1);
    // Nor is a player named twice sold twice.
    const twice = checkSubmission(submission({ transfersOut: [shared, pick("Jackson", "is to sell Jackson")] }), ctx);
    expect(twice.call?.transfersOut).toEqual([{ id: 166, name: "N.Jackson" }]);
  });

  it("rejects a quote that isn't in the transcript", () => {
    const { errors } = checkSubmission(submission({ captain: pick("Haaland", "Haaland scored a hat-trick") }), ctx);
    expect(errors.join(" ")).toMatch(/not in the transcript/);
  });

  it("rejects a quote too short to prove anything", () => {
    const { errors } = checkSubmission(submission({ captain: pick("Haaland", "the captain") }), ctx);
    expect(errors.join(" ")).toMatch(/too short/);
  });

  it("asks for a club when a name is shared, and accepts it", () => {
    const shared = submission({ transfersIn: [pick("Palmer", "bringing in Palmer from Chelsea")] });
    expect(checkSubmission(shared, ctx).errors.join(" ")).toMatch(/could be 2 players/);
    const withClub = submission({ transfersIn: [pick("Palmer", "bringing in Palmer from Chelsea", "CHE")] });
    expect(checkSubmission(withClub, ctx).call?.transfersIn).toEqual([{ id: 154, name: "Palmer" }]);
  });

  it("rejects unknown players, a player bought and sold, and a sold captain", () => {
    expect(checkSubmission(submission({ transfersIn: [pick("Nobody", "Right, my plans for this week")] }), ctx).errors.join(" ")).toMatch(/not an FPL player/);
    const both = submission({ transfersIn: [pick("Jackson", "is to sell Jackson")], captain: pick("Jackson", "is to sell Jackson") });
    const errors = checkSubmission(both, ctx).errors.join(" ");
    expect(errors).toMatch(/both bought and sold/);
    expect(errors).toMatch(/captain N.Jackson is being sold/);
  });

  it("keeps a uniquely named player when the club given is wrong, and lists candidates otherwise", () => {
    // Jackson moved: the model remembers Chelsea, FPL says Aston Villa.
    const moved = submission({ transfersOut: [pick("Nicolas Jackson", "is to sell Jackson", "CHE")] });
    expect(checkSubmission(moved, ctx)).toMatchObject({ errors: [], call: { transfersOut: [{ id: 166, name: "N.Jackson" }] } });
    const wrongClub = submission({ transfersIn: [pick("Palmer", "bringing in Palmer from Chelsea", "LEE")] });
    expect(checkSubmission(wrongClub, ctx).errors.join(" ")).toMatch(/"Palmer" isn't at LEE\. It could be: Palmer \(CHE\), Palmer \(IPS\)/);
    const noClub = submission({ transfersIn: [pick("Palmer", "bringing in Palmer from Chelsea")] });
    expect(checkSubmission(noClub, ctx).errors.join(" ")).toMatch(/Palmer \(CHE\), Palmer \(IPS\)\. Add their club/);
  });

  it("needs a plan quote for a call with no picks", () => {
    const undecided = { transfersOut: [], transfersIn: [], captain: null, status: "provisional" as const, notes: "Torn between two moves." };
    expect(checkSubmission(submission(undecided), ctx).errors.join(" ")).toMatch(/Give planQuote/);
    const quoted = submission({ ...undecided, planQuote: { at: "0:00", quote: "my plans for this week" } });
    expect(checkSubmission(quoted, ctx)).toMatchObject({ errors: [], call: { evidence: [{ at: "12:58", text: "my plans for this week" }] } });
    const invented = submission({ ...undecided, planQuote: { at: "0:00", quote: "I will roll my transfer" } });
    expect(checkSubmission(invented, ctx).errors.join(" ")).toMatch(/planQuote: the quote .* is not in the transcript/);
    // Every call that passes has a quote, so the saved file always validates.
    expect(checkSubmission(submission(), ctx).call?.evidence.length).toBeGreaterThan(0);
  });

  it("returns no call when the creator doesn't share their plans", () => {
    expect(checkSubmission(submission({ mentioned: false }), ctx)).toEqual({ errors: [], call: null });
  });
});

describe("extractCall", () => {
  const episode = {
    creatorId: creator.id,
    kind: "final" as const,
    item: { title: "My FPL Team for GW16", guid: "g", published: new Date("2026-12-18T20:00:00Z"), audioUrl: null, durationSeconds: null },
  };

  it("retries once with the checker's errors, then saves the fixed call", async () => {
    const model = scriptedModel("test", [
      { calls: [{ name: SUBMIT_TOOL, input: submission({ captain: pick("Haaland", "an invented quote") }) }] },
      { calls: [{ name: SUBMIT_TOOL, input: submission() }] },
    ]);
    const result = await extractCall({ model, creator, episode, episodeUrl: "https://traffic.megaphone.fm/x.mp3", gameweek: 16, check: ctx });
    expect(result.attempts).toBe(2);
    expect(result.call?.creatorId).toBe("test-creator");
    expect(result.call?.status).toBe("final");
    const retry = model.requests[1].messages.at(-1);
    expect(JSON.stringify(retry)).toMatch(/not in the transcript/);
  });

  it("keeps an early-week episode provisional, and gives up after two failed checks", async () => {
    const ok = scriptedModel("test", [{ calls: [{ name: SUBMIT_TOOL, input: submission() }] }]);
    const early = await extractCall({ model: ok, creator, episode: { ...episode, kind: "provisional" }, episodeUrl: "https://a.b/x.mp3", gameweek: 16, check: ctx });
    expect(early.call?.status).toBe("provisional");

    const bad = scriptedModel("test", [{ calls: [{ name: SUBMIT_TOOL, input: submission({ transfersIn: [pick("Nobody", "my plans for this week")] }) }] }]);
    const failed = await extractCall({ model: bad, creator, episode, episodeUrl: "https://a.b/x.mp3", gameweek: 16, check: ctx });
    expect(failed.call).toBeNull();
    expect(failed.reason).toMatch(/^check failed/);
  });
});

describe("creator calls file", () => {
  const call = (creatorId: string, published: string, captain = "Haaland"): CreatorCall => ({
    creatorId,
    status: "final",
    episode: { title: "My FPL Team for GW16", url: `https://traffic.megaphone.fm/${creatorId}-${published}.mp3`, published },
    transfersOut: [],
    transfersIn: [],
    captain: { id: 411, name: captain },
    viceCaptain: null,
    chip: null,
    notes: "",
    evidence: [{ at: "14:02", text: "Harland is the captain" }],
  });
  const file = (calls: CreatorCall[]) => ({
    version: 1,
    season: "2026-27",
    gameweek: 16,
    deadline: "2026-12-19T11:00:00.000Z",
    updatedAt: "2026-12-18T21:00:00.000Z",
    model: "claude-sonnet-5-5",
    calls,
  });

  it("validates, and refuses duplicates and episodes after the deadline", () => {
    expect(creatorCallsFileSchema.safeParse(file([call("a", "2026-12-18T20:00:00.000Z")])).success).toBe(true);
    expect(creatorCallsFileSchema.safeParse(file([call("a", "2026-12-18T20:00:00.000Z"), call("a", "2026-12-17T20:00:00.000Z")])).success).toBe(false);
    expect(creatorCallsFileSchema.safeParse(file([call("a", "2026-12-19T12:00:00.000Z")])).success).toBe(false);
  });

  it("merges: a newer episode replaces a creator's call, an older one doesn't", () => {
    const first = [call("a", "2026-12-15T09:00:00.000Z", "First")];
    expect(mergeCall(first, call("a", "2026-12-18T20:00:00.000Z", "Second"))[0].captain?.name).toBe("Second");
    expect(mergeCall(first, call("a", "2026-12-14T09:00:00.000Z", "Older"))[0].captain?.name).toBe("First");
    expect(mergeCall(first, call("b", "2026-12-18T20:00:00.000Z"))).toHaveLength(2);
  });

  it("names files by season and two-digit gameweek", () => {
    expect(creatorCallsPath("content/creator-calls", "2026-27", 7)).toBe("content/creator-calls/2026-27/gw07.json");
  });
});

describe("callsToText", () => {
  const base = {
    status: "final" as const,
    episode: { title: "GW16 | Team", url: "https://traffic.megaphone.fm/a.mp3", published: "2026-12-18T20:00:00.000Z" },
    viceCaptain: null,
    chip: "none" as const,
    notes: "Rolling\nthe other",
    evidence: [{ at: "13:00", text: "is to sell Jackson" }],
  };
  const file = {
    version: 1 as const,
    season: "2026-27",
    gameweek: 16,
    deadline: "2026-12-19T11:00:00.000Z",
    updatedAt: "2026-12-18T21:00:00.000Z",
    model: "claude-sonnet-5-5",
    calls: [
      { ...base, creatorId: "fpl-focal", transfersOut: [{ id: 166, name: "N.Jackson" }], transfersIn: [{ id: 346, name: "Calvert-Lewin" }], captain: { id: 411, name: "Haaland" } },
      { ...base, creatorId: "pras", status: "provisional" as const, transfersOut: [{ id: 166, name: "N.Jackson" }], transfersIn: [], captain: { id: 411, name: "Haaland" }, chip: null },
    ],
  };

  it("summarises the consensus, tables the calls and lists who hasn't posted", () => {
    const text = callsToText(file, ["zophar"]);
    expect(text).toContain("2 creators (1 final, 1 provisional)");
    expect(text).toContain("- Most sold: N.Jackson (2)");
    expect(text).toContain("- Captains: Haaland (2)");
    expect(text).toContain("| FPL Focal | final | N.Jackson | Calvert-Lewin | Haaland | none | Rolling the other |");
    expect(text).toContain("| Pras | provisional | N.Jackson | none | Haaland | not stated |");
    expect(text).toContain("No clear call yet: Zophar.");
    expect(text).toContain("[GW16 \\| Team](https://traffic.megaphone.fm/a.mp3)");
    expect(text).toContain('- 13:00: "is to sell Jackson"');
  });
});

describe("sharedQuoteConflicts", () => {
  const call = (creatorId: string, url: string, quotes: [string, string][]): CreatorCall => ({
    creatorId,
    status: "provisional",
    episode: { title: "Gameweek 16 Pod", url, published: "2026-12-16T01:30:00Z" },
    transfersOut: [],
    transfersIn: [],
    captain: null,
    viceCaptain: null,
    chip: null,
    notes: "",
    evidence: quotes.map(([at, text]) => ({ at, text })),
  });
  const pod = "https://example.com/pod.mp3";

  it("names every creator whose call quotes the same words from the same episode", () => {
    const calls = [
      call("pras", pod, [["77:24", "I'll be doing jackson to tiago"]]),
      call("lateriser", pod, [["79:32", "gross rogers jackson and harland captain"]]),
      call("zophar", pod, [["77:24", "I'll be doing Jackson to Tiago "]]),
      call("fpl-general", "https://example.com/other.mp3", [["77:24", "I'll be doing jackson to tiago"]]),
    ];
    expect(sharedQuoteConflicts(calls)).toEqual(["pras", "zophar"]);
  });

  it("finds nothing when quotes differ, even at the same timestamp", () => {
    expect(sharedQuoteConflicts([call("pras", pod, [["77:24", "one two three"]]), call("zophar", pod, [["77:24", "four five six"]])])).toEqual([]);
    expect(sharedQuoteConflicts([])).toEqual([]);
  });
});
