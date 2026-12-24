import { describe, expect, it } from "vitest";
import { barLayout, dotsPath, niceTicks, seriesInWords, stepPath } from "../src/lib/stats/chart-geometry";

describe("niceTicks", () => {
  it("uses the smallest round step that fits the count", () => {
    expect(niceTicks(0, 13, { count: 5, minStep: 1 })).toEqual([0, 4, 8, 12, 16]);
    expect(niceTicks(0, 1.7, { count: 3 })).toEqual([0, 1, 2]);
    expect(niceTicks(0, 9_012_345, { count: 3, minStep: 1 })).toEqual([0, 5_000_000, 10_000_000]);
    expect(niceTicks(0, 0.4, { count: 3 })).toEqual([0, 0.2, 0.4]);
  });

  it("keeps zero as a tick when scores go below it", () => {
    expect(niceTicks(-4, 11, { count: 5, minStep: 1 })).toEqual([-4, 0, 4, 8, 12]);
    expect(niceTicks(-20, 42, { count: 3, minStep: 1 })).toEqual([-50, 0, 50]);
  });

  it("never steps by less than minStep, and gives an axis even with nothing to show", () => {
    expect(niceTicks(0, 0, { count: 3, minStep: 1 })).toEqual([0, 1]);
    expect(niceTicks(0, 1, { count: 5, minStep: 1 })).toEqual([0, 1]);
    expect(niceTicks(0, 0, { count: 3, minStep: 0.5 })).toEqual([0, 0.5]);
  });

  it("steps prices by £0.5m, £1m or £2m", () => {
    const price = { count: 3, minStep: 0.5, steps: [1, 2, 5] };
    expect(niceTicks(15.4, 15.9, price)).toEqual([15, 15.5, 16]);
    expect(niceTicks(4.4, 5.6, price)).toEqual([4, 5, 6]);
  });

  it("covers the range with evenly spaced ticks, whatever the numbers", () => {
    for (let min = -30; min <= 0; min += 7)
      for (const max of [0, 0.03, 1, 2.71, 6, 17, 99, 101, 12_345, 7_654_321])
        for (const count of [3, 4, 5]) {
          const ticks = niceTicks(min, max, { count });
          expect(ticks.length).toBeGreaterThan(1);
          expect(ticks.length).toBeLessThanOrEqual(count);
          expect(ticks[0]).toBeLessThanOrEqual(min);
          expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(max);
          expect(ticks).toContain(0);
        }
  });
});

describe("stepPath", () => {
  it("holds each value until the next point and skips points that change nothing", () => {
    expect(stepPath([[3, 50], [9, 50], [15, 40.04], [21, 40]])).toBe("M3 50H15V40H21");
    expect(stepPath([[3, 50]])).toBe("M3 50h0");
  });
});

describe("seriesInWords", () => {
  it("names runs of gameweeks, and starts a new one after a blank", () => {
    const points = [1, 2, 3, 5, 7, 8].map((gameweek) => ({ gameweek, value: gameweek * 2 }));
    expect(seriesInWords(points)).toBe("GW1 to GW3: 2, 4, 6; GW5: 10; GW7 to GW8: 14, 16");
  });
});

describe("dotsPath", () => {
  it("marks each point with a segment too short to see, and skips gaps", () => {
    expect(dotsPath([[3, 12.34], null, [15, 0]])).toBe("M3 12.3h.01M15 0h.01");
    expect(dotsPath([])).toBe("");
  });
});

describe("barLayout", () => {
  it("scales bars to the plot in whole pixels, from zero", () => {
    expect(barLayout([2, 13, 0, 6.5], [0, 13], 130)).toEqual({ heights: [20, 130, 0, 65], below: 0 });
  });

  it("always shows a value that isn't zero", () => {
    expect(barLayout([1, 0, 400], [0, 400], 100).heights).toEqual([2, 0, 100]);
  });

  it("leaves room under the zero line for values below it", () => {
    expect(barLayout([-2, 8], [-2, 8], 100)).toEqual({ heights: [20, 80], below: 20 });
  });

  it("draws nothing when there is nothing to scale", () => {
    expect(barLayout([0, 0], [0, 0], 100)).toEqual({ heights: [0, 0], below: 0 });
  });
});
