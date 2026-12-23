import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AvailabilityFlag, availabilityDescription, isDoubt } from "@/components/common/availability-flag";
import { EmptyCard } from "@/components/common/empty-card";
import { fdr, Fx, FxKey } from "@/components/common/fx";
import { POS_CLASS, posClassOf } from "@/components/common/pos";
import { Shirt } from "@/components/common/shirt";
import { Strip } from "@/components/common/strip";
import { Band } from "@/components/layout/band";

// The pieces every page shares in the Matchday design. They are drawn
// hundreds of times a page, so their markup is part of the contract: a class
// or attribute added here is paid for on every player, match and club page.

const html = renderToStaticMarkup;
const css = readFileSync(join(__dirname, "..", "src", "app", "globals.css"), "utf8");

describe("Fx, the fixture difficulty cell", () => {
  it("names the opponent, home or away and the difficulty, so the colour never stands alone", () => {
    const cell = html(<Fx week={[{ opponent: "CRY", home: false, difficulty: 2 }]} />);
    expect(cell).toBe(
      '<span class="fx fdr-2" title="Difficulty 2"><b>CRY</b><small>away</small><span class="sr-only">, difficulty 2</span></span>',
    );
  });

  it("has three colours for five difficulties", () => {
    expect([1, 2, 3, 4, 5].map(fdr)).toEqual(["fdr-2", "fdr-2", "fdr-3", "fdr-4", "fdr-4"]);
  });

  it("draws a blank gameweek as a dashed cell that says so", () => {
    const cell = html(<Fx week={[]} />);
    expect(cell).toContain('class="fx fx-blank"');
    expect(cell).toContain("no match");
  });

  it("stacks the two matches of a double gameweek", () => {
    const cell = html(
      <Fx
        week={[
          { opponent: "TOT", home: false, difficulty: 3 },
          { opponent: "MUN", home: true, difficulty: 4 },
        ]}
      />,
    );
    expect(cell.startsWith('<span class="fx-double">')).toBe(true);
    expect(cell.match(/class="fx fdr-/g)).toHaveLength(2);
    expect(cell).toContain("<b>TOT</b><small>away</small>");
    expect(cell).toContain("<b>MUN</b><small>home</small>");
  });

  it("leaves the colour out of a muted cell but keeps its words", () => {
    const cell = html(<Fx muted week={[{ opponent: "ARS", home: true, difficulty: 5 }]} />);
    expect(cell).toContain('class="fx fx-muted"');
    expect(cell).toContain("difficulty 5");
  });

  it("has one key, in words", () => {
    const key = html(<FxKey>— no match</FxKey>);
    for (const text of ["1 to 2, easy", "3, medium", "4 to 5, hard", "— no match"]) expect(key).toContain(text);
  });
});

describe("Strip, the figure strip", () => {
  it("is one labelled list of figures, each with an optional note", () => {
    const strip = html(
      <Strip
        label="Gameweek 16 in numbers"
        figures={[
          { label: "Average", value: 68, note: "points" },
          { label: "Top scorer", value: "Barnes", word: true },
        ]}
      />,
    );
    expect(strip).toBe(
      '<dl aria-label="Gameweek 16 in numbers" class="strip"><div><dt>Average</dt><dd>68</dd><dd>points</dd></div><div><dt>Top scorer</dt><dd class="word">Barnes</dd></div></dl>',
    );
  });

  it("is styled once, in globals.css, with the overlap a matter for the band", () => {
    expect(css).toMatch(/\n {2}\.strip \{/);
    expect(css).toMatch(/\.band-overlap \+ \* \{[^}]*margin-top: calc\(-1 \* var\(--band-lift\)\)/);
  });
});

describe("Band, the page's green band", () => {
  it("holds the page's one h1", () => {
    const band = html(<Band title="Fixture swings" lead="Whose fixtures are about to turn." />);
    expect(band.match(/<h1/g)).toHaveLength(1);
    expect(band).toContain('<div class="band">');
    expect(band).toContain('<p class="lead">Whose fixtures are about to turn.</p>');
  });

  it("says when the next element overlaps it", () => {
    expect(html(<Band overlap title="Gameweek 16" />)).toContain('<div class="band band-overlap">');
  });

  it("puts `after` behind the right-hand slot, so it follows it on a phone", () => {
    const band = html(<Band title="Planner" aside={<i>pitch</i>} after={<b>rules</b>} />);
    expect(band.indexOf("band-aside")).toBeGreaterThan(band.indexOf("<h1"));
    expect(band.indexOf("band-after")).toBeGreaterThan(band.indexOf("band-aside"));
  });

  it("sets a long title a size smaller", () => {
    expect(html(<Band title="Double and blank gameweek planner for 2026/27" />)).toContain('<h1 class="long">');
    expect(html(<Band title="Players" />)).toContain("<h1>Players</h1>");
  });

  it("keeps its buttons, chips and focus rings out of a card on the grass", () => {
    for (const rule of [".band .btn:not(.panel *)", ".band .btn-brand:not(.panel *)", ".band :is(.chip, .pill):not(.panel *)", ".band .panel :focus-visible"]) {
      expect(css, rule).toContain(`${rule} {`);
    }
  });
});

describe("Shirt", () => {
  it("is a bare reference to the sprite, sized from CSS", () => {
    expect(html(<Shirt club="ARS" />)).toMatch(/^<svg class="shirt" aria-hidden="true"><use href="\/shirts\.svg#[\w-]+"><\/use><\/svg>$/);
    expect(css).toMatch(/\.shirt \{[^}]*width: var\(--shirt, 28px\);[^}]*aspect-ratio: 48 \/ 46;/);
  });

  it("carries a size only when it is a one-off", () => {
    expect(html(<Shirt club="ARS" size={84} />)).toContain('style="--shirt:84px"');
  });
});

describe("AvailabilityFlag", () => {
  const doubt = { status: "doubtful", chance: 75, news: "Knock" } as const;
  const out = { status: "injured", chance: 0, news: "Hamstring injury" } as const;

  it("is a ? while the player may play and a ! when he is out, with FPL's news as its name", () => {
    expect(html(<AvailabilityFlag availability={doubt} />)).toBe(
      `<span class="flag" role="img" aria-label="${availabilityDescription(doubt)}" title="${availabilityDescription(doubt)}">?</span>`,
    );
    expect(html(<AvailabilityFlag availability={out} />)).toContain('class="flag flag-out"');
    expect(html(<AvailabilityFlag availability={out} />)).toContain(">!</span>");
    expect(availabilityDescription(out)).toBe("Injured (0% chance of playing next round): Hamstring injury");
  });

  it("draws nothing for a player with no news", () => {
    expect(html(<AvailabilityFlag availability={null} />)).toBe("");
  });

  it("counts any chance of playing as a doubt", () => {
    expect(isDoubt({ status: "injured", chance: 25, news: "" })).toBe(true);
    expect(isDoubt({ status: "suspended", chance: null, news: "" })).toBe(false);
  });
});

describe("position classes", () => {
  it("go by FPL's element type", () => {
    expect(POS_CLASS.slice(1)).toEqual(["pos-gk", "pos-def", "pos-mid", "pos-fwd"]);
    expect(posClassOf(3)).toBe("pos-mid");
    expect(posClassOf(null)).toBeUndefined();
    expect(posClassOf(9)).toBeUndefined();
    for (const name of POS_CLASS.slice(1)) expect(css).toContain(`.${name} {`);
  });
});

describe("EmptyCard", () => {
  it("says what is missing and where to go, with its shirts hidden from screen readers", () => {
    const card = html(
      <EmptyCard title="No calls yet." actions={<a href="/briefing/">Briefing</a>}>
        They come before the deadline.
      </EmptyCard>,
    );
    expect(card).toContain("No calls yet.");
    expect(card).toContain("They come before the deadline.");
    expect(card).toContain('href="/briefing/"');
    expect(card).toMatch(/<span aria-hidden="true"[^>]*>(?:<span[^>]*><svg[^>]*><use href="\/shirts\.svg#none"><\/use><\/svg><\/span>){3}<\/span>/);
  });
});
