import { describe, expect, it } from "vitest";
import { buildPlayerRows } from "../src/lib/fpl/transforms";
import { packNewsFeed, unpackNewsFeed } from "../src/lib/stats/news-feed";
import { builtPrices, isOldOrder, newsCounts, pricesSince, rowsNow } from "../src/lib/stats/table-news";
import { buildFixtureSnapshot } from "./fixture-client";
import { fit, knock, sampleNews, type NewsEdit } from "./news-sample";

const NOW = Date.parse("2026-09-11T12:00:00Z");
const LATER = "2026-09-12T10:00:00Z";
const { snapshot } = await buildFixtureSnapshot();
const { elements } = snapshot.bootstrap;
const rows = buildPlayerRows(snapshot.bootstrap);
const data = (edits: Record<number, NewsEdit> = {}) => unpackNewsFeed({ ...packNewsFeed(sampleNews(edits, snapshot.bootstrap), "2026-27", NOW), sentAt: NOW });
const well = elements.find((e) => e.status === "a" && e.chance_of_playing_next_round === null)!;
const hurt = elements.find((e) => e.status === "i")!;
const row = (id: number) => rows.find((r) => r.id === id)!;

describe("the players table's rows with the news in them", () => {
  it("are the build's own objects when nothing is new", () => {
    for (const none of [null, data()]) {
      const now = rowsNow(rows, none, LATER);
      expect(now.rows).toBe(rows);
      expect(now).toMatchObject({ flags: 0, prices: 0 });
      expect(now.fresh.size).toBe(0);
    }
  });

  it("take a new flag, one that has gone and a new price, and keep everyone's place", () => {
    const now = rowsNow(rows, data({ [well.id]: { ...knock, now_cost: well.now_cost + 1 }, [hurt.id]: fit }), LATER);
    expect(now.rows.map((r) => r.id)).toEqual(rows.map((r) => r.id));
    expect(now).toMatchObject({ flags: 2, prices: 1 });
    const { row: his, change, was } = now.fresh.get(well.id)!;
    expect(his).toMatchObject({ availability: { status: "doubtful", chance: 50 }, price: (well.now_cost + 1) / 10 });
    expect(his.priceChangeEvent).toBeCloseTo((well.cost_change_event + 1) / 10);
    expect(his.priceChangeStart).toBeCloseTo((well.cost_change_start + 1) / 10);
    expect(change).toEqual({ now: his.availability });
    expect(was).toBe(well.now_cost);
    expect(now.fresh.get(hurt.id)).toMatchObject({ row: { availability: null }, change: { now: null }, was: null });
    expect(now.rows.filter((r, i) => r !== rows[i])).toHaveLength(2);
  });

  it("don't say what a price has moved this gameweek once the deadline has passed", () => {
    const news = data({ [well.id]: { now_cost: well.now_cost + 1 } });
    for (const deadline of [new Date(NOW).toISOString(), "2026-09-11T11:00:00Z"]) {
      const { row: his } = rowsNow(rows, news, deadline).fresh.get(well.id)!;
      expect(his.priceChangeEvent).toBe(row(well.id).priceChangeEvent);
      expect(his.price).toBe((well.now_cost + 1) / 10);
    }
    expect(rowsNow(rows, news, null).fresh.get(well.id)!.row.priceChangeEvent).toBeCloseTo((well.cost_change_event + 1) / 10);
  });
});

describe("an order from before the news", () => {
  const built = rowsNow(rows, null, LATER);
  const dearer = rowsNow(rows, data({ [well.id]: { now_cost: well.now_cost + 1 } }), LATER);
  it("is old only when it is by price, or the filter is, and a price is new", () => {
    for (const column of ["price", "priceChangeEvent", "priceChangeStart"]) expect(isOldOrder(built, dearer, column, false)).toBe(true);
    expect(isOldOrder(built, dearer, "totalPoints", false)).toBe(false);
    expect(isOldOrder(built, dearer, "totalPoints", true)).toBe(true);
    expect(isOldOrder(dearer, dearer, "price", true)).toBe(false);
    expect(isOldOrder(dearer, rowsNow(rows, data({ [well.id]: { ...knock, now_cost: well.now_cost + 1 } }), LATER), "price", true)).toBe(false);
    expect(isOldOrder(built, rowsNow(rows, data({ [well.id]: knock }), LATER), "price", true)).toBe(false);
  });
});

describe("every price since a build", () => {
  const prices = builtPrices(elements);
  it("is none with the build's own", () => expect(pricesSince(prices, data())).toEqual([]));

  it("lists rises, then falls, and leaves out players the build didn't have", () => {
    const changed = pricesSince(prices, data({ [well.id]: { now_cost: well.now_cost + 2 }, [hurt.id]: { now_cost: hurt.now_cost - 1 } }));
    expect(changed).toEqual([
      { id: well.id, was: well.now_cost, now: well.now_cost + 2 },
      { id: hurt.id, was: hurt.now_cost, now: hurt.now_cost - 1 },
    ]);
    const without = prices.map((p, id) => (id === well.id ? 0 : p));
    expect(pricesSince(without, data({ [well.id]: { now_cost: well.now_cost + 2 } }))).toEqual([]);
  });
});

it("counts what is new in words", () => {
  expect(newsCounts({ flags: 0, prices: 0 })).toBe("");
  expect(newsCounts({ flags: 1, prices: 0 })).toBe("1 injury or ban update (ringed)");
  expect(newsCounts({ flags: 2, prices: 1 })).toBe("2 injury or ban updates (ringed) and 1 price (▲▼)");
});
