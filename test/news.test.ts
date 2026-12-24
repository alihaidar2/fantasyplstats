import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildToolsData } from "../src/lib/stats/tools-data";
import {
  availabilityWords,
  changeWords,
  isNewsFeed,
  mergeNews,
  mostOwnedNews,
  newPrice,
  newsChange,
  newsRows,
  OLD_NEWS_MS,
  packNewsFeed,
  readRows,
  unpackNewsFeed,
  type NewsFeed,
} from "../src/lib/stats/news-feed";
import { ASK_AGAIN_MS, createNewsStore, NEWER_BY_MS, newsAge, newsFor, RETRY_MS } from "../src/lib/stats/news-store";
import { applyNews, freshWords, squadNews } from "../src/lib/stats/planner-news";
import { decodeToolsData } from "../src/lib/stats/tools";
import { buildFixtureSnapshot } from "./fixture-client";
import { fit, knock, sampleNews, type NewsEdit } from "./news-sample";

const MINUTE = 60_000;
const NOW = Date.parse("2026-09-11T12:00:00Z");
const SEASON = "2026-27";
const { snapshot } = await buildFixtureSnapshot();
const all = (edits: Record<number, NewsEdit> = {}) => sampleNews(edits, snapshot.bootstrap);
const feed = (edits: Record<number, NewsEdit> = {}, fetchedAt = NOW): NewsFeed => ({ ...packNewsFeed(all(edits), SEASON, fetchedAt), sentAt: fetchedAt });
const data = (edits: Record<number, NewsEdit> = {}) => unpackNewsFeed(feed(edits));
const [first, second] = snapshot.bootstrap.elements.map((e) => e.id);

describe("the feed", () => {
  it("has every flagged player and every price, and survives the journey", () => {
    const sent = JSON.parse(JSON.stringify(feed({ [first]: knock, [second]: fit })));
    expect(isNewsFeed(sent)).toBe(true);
    const read = unpackNewsFeed(sent);
    expect(read.flagged.get(first)).toMatchObject({ availability: { status: "doubtful", chance: 50 }, added: Date.parse("2026-09-11T10:30:00Z") });
    expect(read.flagged.has(second)).toBe(false);
    for (const e of snapshot.bootstrap.elements) expect(read.prices[e.id]).toBe(e.now_cost);
    expect(read.prices[0]).toBe(0);
    for (const bad of [null, {}, { error: "fpl_unavailable" }, { ...sent, v: 2 }, { ...sent, prices: null }]) expect(isNewsFeed(bad)).toBe(false);
  });

  it("sends only the id of a player who left long ago", () => {
    const left = (ago: number): NewsEdit => ({ status: "u", chance_of_playing_next_round: 0, news: "Has joined Leeds on loan", news_added: new Date(NOW - ago).toISOString() });
    const sent = feed({ [first]: left(OLD_NEWS_MS + MINUTE), [second]: left(OLD_NEWS_MS - MINUTE) });
    expect(sent.gone).toContain(first);
    expect(sent.gone).not.toContain(second);
    expect(sent.flagged.some(([id]) => id === first)).toBe(false);
    const read = unpackNewsFeed(sent);
    expect(newsChange({ status: "unavailable", chance: 0, news: "Has joined Leeds on loan" }, read, first)).toBeNull();
    expect(newsChange(null, read, first)).toEqual({ now: { status: "unavailable", chance: null, news: "" } });
  });

  it("stays small, however long FPL's news gets", () => {
    const edits = Object.fromEntries(snapshot.bootstrap.elements.map((e) => [e.id, { ...knock, news: "x".repeat(5_000) }]));
    const sent = JSON.stringify(feed(edits));
    expect(sent.length).toBeLessThan(snapshot.bootstrap.elements.length * 320);
    expect(gzipSync(JSON.stringify(feed())).length).toBeLessThan(10_000);
  });
});

describe("what is new", () => {
  it("finds nothing in the data the page was built from", () => {
    const same = data();
    const built = readRows(newsRows(all()));
    expect(mergeNews(built, same).filter((p) => p.changed)).toEqual([]);
    expect(mergeNews(built, null)).toHaveLength(built.length);
    const tools = decodeToolsData(buildToolsData(snapshot));
    expect(applyNews(tools, same)).toBe(tools);
    expect(applyNews(tools, null)).toBe(tools);
  });

  it("puts a flag, a changed one and one that has gone in words", () => {
    const d = data({ [first]: knock });
    expect(changeWords(newsChange(null, d, first)!)).toBe("Now doubtful, 50%: Knock");
    expect(newsChange({ status: "doubtful", chance: 50, news: " Knock - 50% chance of playing " }, d, first)).toBeNull();
    expect(newsChange({ status: "doubtful", chance: 75, news: "Knock - 75% chance of playing" }, d, first)).not.toBeNull();
    expect(changeWords(newsChange({ status: "injured", chance: 0, news: "Knock" }, data({ [first]: fit }), first)!)).toBe("Now available");
    expect(availabilityWords({ status: "injured", chance: 0, news: "Hamstring injury - Expected back 2 Jan" })).toBe("Injured: Hamstring injury - Expected back 2 Jan");
    expect(availabilityWords({ status: "not-eligible", chance: null, news: "" })).toBe("Not eligible");
  });

  it("says nothing about a player FPL's answer doesn't have", () => {
    expect(newsChange({ status: "injured", chance: 0, news: "Knock" }, data(), 4_999)).toBeNull();
    expect(newPrice(55, data(), 4_999)).toBeNull();
  });

  it("finds a new price", () => {
    const price = snapshot.bootstrap.elements[0].now_cost;
    expect(newPrice(price, data(), first)).toBeNull();
    expect(newPrice(price, data({ [first]: { now_cost: price + 1 } }), first)).toBe(price + 1);
  });

  it("keeps the most-owned list as long as it was, with a new flag in its place and a cleared one marked", () => {
    const everyoneFit = Object.fromEntries(snapshot.bootstrap.elements.map((e) => [e.id, fit]));
    const ids = snapshot.bootstrap.elements.slice(0, 4).map((e) => e.id);
    const owned = (percent: string, edit: NewsEdit): NewsEdit => ({ ...edit, selected_by_percent: percent });
    const built = readRows(newsRows(all({ ...everyoneFit, [ids[0]]: owned("30.0", knock), [ids[1]]: owned("20.0", knock), [ids[2]]: owned("10.0", knock) })));
    const now = data({ ...everyoneFit, [ids[1]]: owned("20.5", knock), [ids[2]]: owned("10.0", knock), [ids[3]]: owned("25.0", knock) });
    const list = mostOwnedNews(built, now, 3);
    expect(list.map((p) => [p.id, p.changed, p.owned])).toEqual([
      [ids[0], true, 30],
      [ids[3], true, 25],
      [ids[1], false, 20],
    ]);
    expect(list[0].availability).toBeNull();
  });
});

describe("the planner's data", () => {
  it("takes flags and prices, keeps the expected points, and marks who is new", () => {
    const tools = decodeToolsData(buildToolsData(snapshot));
    const [a, b] = tools.players;
    const next = applyNews(tools, data({ [a.id]: { ...knock, now_cost: a.price + 1 }, [b.id]: { now_cost: b.price - 1 } }));
    const [na, nb] = [next.byId.get(a.id)!, next.byId.get(b.id)!];
    expect(na).toMatchObject({ price: a.price + 1, availability: { status: "doubtful", chance: 50 }, fresh: { flag: true, oldPrice: a.price } });
    expect(na.xp).toBe(a.xp);
    expect(freshWords(na)).toMatch(/^Now doubtful, 50%: Knock\. Now £\d+\.\dm, was £\d+\.\dm$/);
    expect(nb.fresh).toEqual({ flag: false, oldPrice: b.price });
    expect(next.players.filter((p) => p.fresh)).toHaveLength(2);
    expect(tools.byId.get(a.id)).toBe(a);
    expect(squadNews([a, b])).toBe("");
    expect(squadNews([nb, na])).toBe(`New from FPL on ${a.name} and ${b.name}.`);
    expect(squadNews([na])).toContain(a.name);
  });
});

/** A tab with a clock and an API that are moved by hand. */
function tab() {
  let time = NOW;
  let visible = true;
  let failing = false;
  let readAt = (): number => time;
  let listener: (() => void) | null = null;
  const asked: number[] = [];
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const store = createNewsStore({
    now: () => time,
    isVisible: () => visible,
    onVisibility: (run) => {
      listener = run;
      return () => (listener = null);
    },
    load: async () => {
      asked.push(time);
      if (failing) throw new Error("down");
      return { ...feed({}, readAt()), sentAt: time };
    },
  });
  return {
    store,
    asked,
    listening: () => listener !== null,
    fail: (on: boolean) => void (failing = on),
    readFrom: (at: () => number) => void (readAt = at),
    pass: (ms: number) => void (time += ms),
    async show(on: boolean) {
      visible = on;
      listener?.();
      await settle();
    },
    async open(builtAt = NOW - 5 * 60 * MINUTE) {
      const close = store.open(new Date(builtAt).toISOString());
      await settle();
      return close;
    },
  };
}

describe("when a page asks", () => {
  it("asks once when it is opened, whatever it is made of, and never on a timer", async () => {
    const t = tab();
    await Promise.all([t.open(), t.open(), t.open()]);
    expect(t.asked).toHaveLength(1);
    t.pass(10 * 60 * MINUTE);
    expect(t.asked).toHaveLength(1);
  });

  it("asks again when the tab is come back to after 15 minutes, not before", async () => {
    const t = tab();
    await t.open();
    t.pass(ASK_AGAIN_MS - 1);
    await t.show(false);
    await t.show(true);
    expect(t.asked).toHaveLength(1);
    t.pass(1);
    await t.show(false);
    expect(t.asked).toHaveLength(1);
    await t.show(true);
    expect(t.asked).toHaveLength(2);
  });

  it("keeps its answer from page to page, and stops listening when none is open", async () => {
    const t = tab();
    const close = await t.open();
    close();
    expect(t.listening()).toBe(false);
    t.pass(MINUTE);
    await t.open();
    expect(t.asked).toHaveLength(1);
    expect(t.store.getState()).not.toBeNull();
  });

  it("waits for a tab opened in the background, and doesn't ask for a page built just now", async () => {
    const hidden = tab();
    await hidden.show(false);
    await hidden.open();
    expect(hidden.asked).toHaveLength(0);
    await hidden.show(true);
    expect(hidden.asked).toHaveLength(1);

    const fresh = tab();
    await fresh.open(NOW - NEWER_BY_MS + 1);
    expect(fresh.asked).toHaveLength(0);
  });

  it("is quiet when the API fails, and lets the next page try again a minute later", async () => {
    const t = tab();
    t.fail(true);
    await t.open();
    expect(t.store.getState()).toBeNull();
    await t.open();
    expect(t.asked).toHaveLength(1);
    t.pass(RETRY_MS);
    t.fail(false);
    await t.open();
    expect(t.asked).toHaveLength(2);
    expect(t.store.getState()).not.toBeNull();
  });

  it("never goes back to an older answer", async () => {
    const t = tab();
    await t.open();
    t.pass(ASK_AGAIN_MS);
    t.readFrom(() => NOW - 60 * MINUTE);
    await t.show(true);
    expect(t.asked).toHaveLength(2);
    expect(t.store.getState()!.data.fetchedAt).toBe(NOW);
  });

  it("gives a page only news from its season, read clearly after it was built, with its true age", async () => {
    const t = tab();
    t.readFrom(() => NOW - 6 * MINUTE);
    await t.open();
    const state = t.store.getState()!;
    const iso = (ms: number) => new Date(ms).toISOString();
    expect(newsFor(state, SEASON, iso(NOW - 60 * MINUTE))).toBe(state);
    expect(newsFor(state, "2027-28", iso(NOW - 60 * MINUTE))).toBeNull();
    expect(newsFor(state, SEASON, iso(NOW))).toBeNull();
    expect(newsFor(state, SEASON, iso(NOW - 6 * MINUTE - NEWER_BY_MS))).toBeNull();
    expect(newsFor(null, SEASON, iso(NOW))).toBeNull();
    expect(newsAge(state, NOW + 4 * MINUTE)).toBe(10 * MINUTE);
  });
});
