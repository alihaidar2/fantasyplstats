// What FPL's data looks like next August, made from a snapshot of this season,
// so the site can be tried on it months early (test/new-season.test.ts, and
// `npx tsx scripts/rehearse-season.ts` for a whole build). Nothing here calls FPL.
//
// `nextSeason`: the new game is out and Gameweek 1 is next. Ids are dealt
// again, so the same number is another player and, for most, another club;
// three clubs are replaced; prices are reset; nobody has played. FPL's player
// list still carries last season's totals until the first match, so they are
// left in.
//
// `seasonOver`: the last match of this season has been played and FPL names
// no next gameweek.

import type { Snapshot } from "../src/lib/fpl";

const YEAR_MS = 364 * 86_400_000; // 52 weeks, so weekdays stay as they were.
const later = (iso: string | null) => (iso === null ? null : new Date(Date.parse(iso) + YEAR_MS).toISOString().replace(".000Z", "Z"));

/** The clubs that come up, for those going down: [code, name, short name]. */
const PROMOTED = [
  [13, "Leicester", "LEI"],
  [45, "Norwich", "NOR"],
  [20, "Southampton", "SOU"],
] as const;

/** 1..n in an order that is the same every time. */
function deal(n: number, seed = 7): number[] {
  const ids = Array.from({ length: n }, (_, i) => i + 1);
  let state = seed;
  for (let i = n - 1; i > 0; i--) {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    const j = state % (i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

export interface NextSeason {
  snapshot: Snapshot;
  /** Codes of the clubs that went down, and of the players who left with them. */
  relegated: number[];
  left: number[];
}

export function nextSeason(snapshot: Snapshot, now = new Date(Date.parse(snapshot.bootstrap.events[0].deadline_time!) + YEAR_MS - 21 * 86_400_000)): NextSeason {
  const { bootstrap, fixtures } = snapshot;

  // The three clubs last in the list go down. FPL numbers clubs alphabetically.
  const down = [...bootstrap.teams].sort((a, b) => b.id - a.id).slice(0, PROMOTED.length);
  const slots = bootstrap.teams.map((t) => {
    const i = down.indexOf(t);
    return i < 0 ? { was: t.id, code: t.code, name: t.name, short_name: t.short_name } : { was: t.id, code: PROMOTED[i][0], name: PROMOTED[i][1], short_name: PROMOTED[i][2] };
  });
  slots.sort((a, b) => a.name.localeCompare(b.name));
  const teamId = new Map(slots.map((s, i) => [s.was, i + 1]));
  const teamCode = new Map(slots.map((s, i) => [i + 1, s.code]));

  // Half of a relegated club's players leave the game; the rest move to the club that takes its place.
  const gone = new Set(down.map((t) => t.id));
  const stay = bootstrap.elements.filter((e) => !gone.has(e.team) || e.id % 2 === 0);
  const left = bootstrap.elements.filter((e) => !stay.includes(e)).map((e) => e.code);
  const ids = deal(stay.length);
  const elements = stay
    .map((e, i) => {
      const team = teamId.get(e.team)!;
      return {
        ...e,
        id: ids[i],
        team,
        team_code: teamCode.get(team)!,
        status: "a",
        news: "",
        news_added: null,
        chance_of_playing_next_round: null,
        now_cost: Math.max(40, Math.round(e.now_cost / 5) * 5),
        cost_change_event: 0,
        cost_change_start: 0,
        transfers_in_event: 0,
        transfers_out_event: 0,
      };
    })
    .sort((a, b) => a.id - b.id);

  const matchIds = deal(fixtures.length, 11);
  return {
    relegated: down.map((t) => t.code),
    left,
    snapshot: {
      ...snapshot,
      generatedAt: now.toISOString(),
      mode: "full",
      bootstrap: {
        ...bootstrap,
        events: bootstrap.events.map((e) => ({
          ...e,
          deadline_time: later(e.deadline_time),
          finished: false,
          data_checked: false,
          is_previous: false,
          is_current: false,
          is_next: e.id === 1,
          average_entry_score: 0,
          highest_score: null,
          most_captained: null,
          most_transferred_in: null,
          most_selected: null,
          most_vice_captained: null,
          transfers_made: 0,
          top_element_info: null,
          chip_plays: [],
          ranked_count: 0,
        })),
        teams: slots.map(({ code, name, short_name }, i) => ({ id: i + 1, code, name, short_name })),
        elements,
      },
      fixtures: fixtures
        .map((f, i) => ({
          ...f,
          id: matchIds[i],
          kickoff_time: later(f.kickoff_time),
          started: false,
          finished: false,
          finished_provisional: false,
          minutes: 0,
          team_h: teamId.get(f.team_h)!,
          team_a: teamId.get(f.team_a)!,
          team_h_score: null,
          team_a_score: null,
          stats: [],
        }))
        .sort((a, b) => a.id - b.id),
      summaries: Object.fromEntries(elements.map((e) => [String(e.id), { history: [] }])),
      dreamTeams: {},
      live: null,
      previousLive: undefined,
    },
  };
}

/** The season after its last match: everything played (1–1 where it wasn't yet) and settled, and no gameweek next. */
export function seasonOver(snapshot: Snapshot): Snapshot {
  const { bootstrap, fixtures } = snapshot;
  const last = Math.max(...bootstrap.events.map((e) => e.id));
  const lastKickoff = Math.max(...fixtures.map((f) => Date.parse(f.kickoff_time ?? "") || 0));
  return {
    ...snapshot,
    generatedAt: new Date(lastKickoff + 3 * 86_400_000).toISOString(),
    bootstrap: {
      ...bootstrap,
      events: bootstrap.events.map((e) => ({
        ...e,
        finished: true,
        data_checked: true,
        is_previous: e.id === last - 1,
        is_current: e.id === last,
        is_next: false,
        average_entry_score: e.average_entry_score || 50,
        highest_score: e.highest_score ?? 100,
      })),
    },
    fixtures: fixtures.map((f) => ({
      ...f,
      event: f.event ?? last,
      started: true,
      finished: true,
      finished_provisional: true,
      minutes: 90,
      team_h_score: f.team_h_score ?? 1,
      team_a_score: f.team_a_score ?? 1,
    })),
    live: snapshot.live && { ...snapshot.live, gameweek: last, elements: [] },
  };
}

/**
 * Next August an hour into the season: Gameweek 1 is current and its first
 * match is in play, 1–0 to the home side. `scorer` got the goal.
 */
export function kickedOff(next: Snapshot): { snapshot: Snapshot; match: number; scorer: number } {
  const copy = structuredClone(next);
  const { bootstrap, fixtures } = copy;
  for (const e of bootstrap.events) Object.assign(e, { is_current: e.id === 1, is_next: e.id === 2 });
  const [match] = fixtures.filter((f) => f.event === 1).sort((a, b) => a.kickoff_time!.localeCompare(b.kickoff_time!) || a.id - b.id);
  const eleven = (team: number) => bootstrap.elements.filter((e) => e.team === team).slice(0, 11);
  const home = eleven(match.team_h);
  const away = eleven(match.team_a);
  const scorer = home.find((e) => e.element_type > 1)!.id;
  const bps = (players: typeof home) => players.map((e, i) => ({ element: e.id, value: e.id === scorer ? 40 : 20 - i }));
  Object.assign(match, {
    started: true,
    minutes: 60,
    team_h_score: 1,
    team_a_score: 0,
    stats: [
      { identifier: "goals_scored", h: [{ element: scorer, value: 1 }], a: [] },
      { identifier: "bonus", h: [], a: [] },
      { identifier: "bps", h: bps(home), a: bps(away) },
    ],
  });
  const nothing = {
    clean_sheets: 0, goals_conceded: 0, own_goals: 0, penalties_saved: 0, penalties_missed: 0, yellow_cards: 0,
    red_cards: 0, saves: 0, bonus: 0, assists: 0, defensive_contribution: 0, starts: 1, in_dreamteam: false,
    clearances_blocks_interceptions: 0, recoveries: 0, tackles: 0, influence: "0.0", creativity: "0.0", threat: "0.0", ict_index: "0.0",
    expected_goals: "0.00", expected_assists: "0.00", expected_goal_involvements: "0.00", expected_goals_conceded: "0.00",
  };
  const elements = [...home, ...away].map((e) => ({
    id: e.id,
    stats: { ...nothing, minutes: 60, total_points: e.id === scorer ? 6 : 2, goals_scored: Number(e.id === scorer), bps: e.id === scorer ? 40 : 10 },
    explain: [
      {
        fixture: match.id,
        stats: [
          { identifier: "minutes", points: 2, value: 60 },
          ...(e.id === scorer ? [{ identifier: "goals_scored", points: 4, value: 1 }] : []),
        ],
      },
    ],
  }));
  return {
    match: match.id,
    scorer,
    snapshot: {
      ...copy,
      generatedAt: new Date(Date.parse(match.kickoff_time!) + 75 * 60_000).toISOString(),
      live: { gameweek: 1, elements, status: { status: [{ event: 1, date: match.kickoff_time!.slice(0, 10), points: "p", bonus_added: false }], leagues: "" } },
    },
  };
}
