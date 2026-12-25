// Where the squad planner keeps a visitor's squad in their browser, shared
// with the pages that read it: the planner itself, the home page's "Your
// squad" card, the live page, and the comparisons on Elite teams and Top
// managers. No imports: it is in the home page's JavaScript.

export const PLANNER_STORAGE_KEY = "fplstats-planner";
/** Fired in this tab when the saved squad changes; other tabs get the browser's `storage` event. */
const CHANGED = "fplstats-planner-saved";

const FULL_SQUAD = 15;

/** The team FPL showed when the squad was imported: how it was really fielded in `gameweek`, chip and hit included. */
export interface SavedTeam {
  gameweek: number;
  /** That gameweek was a Free Hit, and `picks` is the squad FPL went back to, not the one that played. */
  freeHit: boolean;
  /** As FPL names it ("3xc"), or null. */
  chip: string | null;
  /** Points taken off for extra transfers. */
  cost: number;
  /** The first 11 started. */
  picks: number[];
  captain: number | null;
}

export interface SavedPlan {
  season: string;
  /** The planner's link query (encodePlannerState). */
  search: string;
  /** When the squad last changed. Missing from squads saved before this was kept. */
  at?: string;
  /** What each player in the squad cost when he was first saved in it: [id, tenths]. */
  prices?: [id: number, price: number][];
  /** Only while the squad is still the imported one. */
  team?: SavedTeam;
}

const isInt = (v: unknown): v is number => Number.isInteger(v);

/** A saved squad from storage's text, without whatever in it can't be used. */
export function parseSavedPlan(text: string | null): SavedPlan | null {
  try {
    const raw = JSON.parse(text ?? "null") as Partial<SavedPlan> | null;
    if (!raw || typeof raw.season !== "string" || typeof raw.search !== "string") return null;
    const { season, search, at, prices, team } = raw;
    const okTeam =
      typeof team === "object" &&
      team !== null &&
      isInt(team.gameweek) &&
      isInt(team.cost) &&
      Array.isArray(team.picks) &&
      team.picks.length === FULL_SQUAD &&
      team.picks.every(isInt);
    return {
      season,
      search,
      ...(typeof at === "string" && !Number.isNaN(Date.parse(at)) ? { at } : {}),
      ...(Array.isArray(prices) ? { prices: prices.filter((p) => Array.isArray(p) && isInt(p[0]) && isInt(p[1])) } : {}),
      ...(okTeam ? { team } : {}),
    };
  } catch {
    return null;
  }
}

/** Storage's own text, for useSyncExternalStore: it is the same string until the squad changes. Null when storage is blocked. */
export function savedPlanText(): string | null {
  try {
    return window.localStorage.getItem(PLANNER_STORAGE_KEY);
  } catch {
    return null;
  }
}

export const readPlan = (): SavedPlan | null => parseSavedPlan(savedPlanText());

/** The saved squad for this season, if storage works and holds one. */
export function readSavedPlan(season: string): string {
  const saved = readPlan();
  return saved?.season === season ? saved.search : "";
}

/**
 * The season of a squad saved in another season ("2026-27"), or null. Its ids
 * name other players now, so it can't be loaded, but the page should say why
 * the squad is gone.
 */
export function savedPlanFromOtherSeason(season: string): string | null {
  const saved = readPlan();
  return saved && saved.search !== "" && saved.season !== season ? saved.season : null;
}

/** Calls back when the saved squad changes, in this tab or another. */
export function onSavedPlan(run: () => void): () => void {
  window.addEventListener("storage", run);
  window.addEventListener(CHANGED, run);
  return () => {
    window.removeEventListener("storage", run);
    window.removeEventListener(CHANGED, run);
  };
}

/** What is being saved: the squad's players after transfers, with what they cost now, and the team when it has just been imported. */
export interface PlanToSave {
  season: string;
  search: string;
  players: readonly (readonly [id: number, price: number])[];
  team?: SavedTeam;
}

const idsOf = (search: string) => (new URLSearchParams(search).get("squad") ?? "").split(".").map(Number).sort((a, b) => a - b).join();

/**
 * The next thing to keep. Opening the planner saves the squad it just read, so
 * an unchanged squad keeps its date. A player who stays keeps the price he was
 * first saved at, and an imported team is forgotten once its 15 are not the squad.
 */
export function nextSavedPlan(before: SavedPlan | null, { season, search, players, team }: PlanToSave, now: string): SavedPlan {
  const last = before?.season === season ? before : null;
  if (last && last.search === search && !team) return last;
  if (search === "") return { season, search };
  const was = new Map(last?.prices);
  const fielded = team ?? (last?.team && idsOf(search) === [...last.team.picks].sort((a, b) => a - b).join() ? last.team : undefined);
  return {
    season,
    search,
    at: now,
    prices: players.map(([id, price]) => [id, was.get(id) ?? price]),
    ...(fielded ? { team: fielded } : {}),
  };
}

/** Puts back a squad that was read earlier (Undo), or null for none. False when the browser won't keep it. */
export function putPlan(plan: SavedPlan | null): boolean {
  try {
    if (plan) window.localStorage.setItem(PLANNER_STORAGE_KEY, JSON.stringify(plan));
    else window.localStorage.removeItem(PLANNER_STORAGE_KEY);
  } catch {
    // Private mode or full storage.
    return false;
  }
  window.dispatchEvent(new Event(CHANGED));
  return true;
}

export const savePlan = (plan: PlanToSave): boolean => putPlan(nextSavedPlan(readPlan(), plan, new Date().toISOString()));

/** full: 15 players and no sale waiting for a replacement. part: fewer. old: another season's ids. */
export type SquadState = "full" | "part" | "old";

/**
 * Puts the saved squad's state on <html> as data-squad before the first paint,
 * so the page can hold the room for what it will show about the squad
 * (your-squad.module.css), or show the line inviting one. It says what
 * `squadState` says, which the page uses once it is running; a test keeps the
 * two together.
 */
export const squadScript = (season: string): string =>
  `try{var s=JSON.parse(localStorage.getItem(${JSON.stringify(PLANNER_STORAGE_KEY)})),q=s&&s.search&&new URLSearchParams(s.search);if(q)document.documentElement.dataset.squad=s.season!==${JSON.stringify(season)}?"old":(q.get("squad")||"").split(".").length===${FULL_SQUAD}&&!/(^|\\.)0(\\.|$)/.test(q.get("in")||"")?"full":"part"}catch(e){}`;

export function squadState(saved: SavedPlan | null, season: string): SquadState | null {
  if (!saved || saved.search === "") return null;
  if (saved.season !== season) return "old";
  const params = new URLSearchParams(saved.search);
  const whole = (params.get("squad") ?? "").split(".").length === FULL_SQUAD && !/(^|\.)0(\.|$)/.test(params.get("in") ?? "");
  return whole ? "full" : "part";
}
