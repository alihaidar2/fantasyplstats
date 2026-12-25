import { afterEach, describe, expect, it, vi } from "vitest";
import { readTeamId, seasonTeamScript } from "../src/components/features/tools/rivals-storage";

afterEach(() => vi.unstubAllGlobals());

describe("the room held for a saved team", () => {
  it("is held exactly when the page will open one", () => {
    for (const season of ["2026-27", "2027-28"]) {
      for (const saved of [null, "", "123", "123@2026-27", "123@2027-28", "123@", "0@2026-27", "abc@2026-27", "12345678901@2026-27", "@2026-27"]) {
        const localStorage = { getItem: () => saved };
        const dataset: Record<string, string> = {};
        new Function("localStorage", "document", seasonTeamScript(season))(localStorage, { documentElement: { dataset } });
        vi.stubGlobal("window", { localStorage });
        expect("seasonTeam" in dataset, `${saved} in ${season}`).toBe(readTeamId(season) !== "");
      }
    }
  });
});
