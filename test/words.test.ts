import { describe, expect, it } from "vitest";
import { matchStageLabel, ordinal, type MatchStage } from "../src/lib/stats/words";

describe("shared wording", () => {
  it("writes places", () => {
    expect([1, 2, 3, 4, 10, 11, 12, 13, 21, 22, 23, 101, 111, 112].map(ordinal)).toEqual([
      "1st", "2nd", "3rd", "4th", "10th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "111th", "112th",
    ]);
  });

  it("names a match's stage as the live cards, the match pages and the score tiles always have", () => {
    const stages: MatchStage[] = ["postponed", "upcoming", "live", "full-time", "confirmed"];
    expect(stages.slice(1).map((s) => matchStageLabel(s, "card"))).toEqual(["Not started", "Live", "Full time · provisional", "Confirmed"]);
    expect(stages.map((s) => matchStageLabel(s, "page", { minutes: 0 }))).toEqual(["Postponed", "Not started", "Live", "Provisional", "Full time"]);
    expect(stages.slice(1).map((s) => matchStageLabel(s, "tile"))).toEqual(["Date to come", "Live", "Full time", "Confirmed"]);
    expect((["card", "page", "tile"] as const).map((p) => matchStageLabel("live", p, { minutes: 67 }))).toEqual(["Live · 67′", "Live, 67'", "67′"]);
    expect([matchStageLabel("upcoming", "card", { kickoff: "15:00" }), matchStageLabel("upcoming", "tile", { kickoff: "Sat 15:00" })]).toEqual(["Kick-off 15:00", "Sat 15:00"]);
  });
});
