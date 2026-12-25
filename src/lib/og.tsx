// Draws the share pictures (src/lib/share-images.ts): 1200×630 PNGs rendered
// at build time by next/og and written to out/. They look like the top of a
// page: the grass band in white on green, with a white card that shows what
// the page is about. The card is a sketch, with no names and no real figures,
// so a picture that a chat has kept for weeks is never wrong. No crests, photos or
// Premier League marks: shirts are the site's own plain ones.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import type { CSSProperties, ReactNode } from "react";
import { SHARE_IMAGES, type ShareImageId } from "@/lib/share-images";
import { KITS, shirtSvg, type Kit } from "@/lib/shirts";
import { SITE_NAME, SITE_OG_IMAGE, SITE_URL } from "@/lib/site";

/** The light theme's tokens (globals.css), which an image can't read. */
const C = {
  grass: "#116b3d",
  stripe: "#137041",
  brand: "#0d6b3c",
  soft: "#dff0e4",
  panel: "#ffffff",
  sunk: "#f2f6f3",
  fg: "#12261b",
  subtle: "#56685e",
  track: "#d3ded6",
  danger: "#b92c22",
  amber: "#d99a00",
  easy: ["#cfeeda", "#0b4d2b"],
  medium: ["#e6ece8", "#3a4f44"],
  hard: ["#fbd8d3", "#85180f"],
} as const;

type OgFont = { name: string; data: Buffer; weight: 400 | 700 | 900; style: "normal" };

let fonts: Promise<OgFont[]> | undefined;

/**
 * Geist from the `geist` package, read from disk once per build worker.
 * Never load fonts over the network here: the build must work offline. That
 * is also why arrows and ticks are drawn as shapes: for a character the font
 * doesn't have, next/og would go and look for one online.
 */
function ogFonts(): Promise<OgFont[]> {
  fonts ??= Promise.all(
    ([[400, "Medium"], [700, "Bold"], [900, "Black"]] as const).map(async ([weight, file]) => ({
      name: "Geist",
      data: await readFile(path.join(process.cwd(), `node_modules/geist/dist/fonts/geist-sans/Geist-${file}.ttf`)),
      weight,
      style: "normal" as const,
    })),
  );
  return fonts;
}

const domain = new URL(SITE_URL).host;

// ─── Pieces ─────────────────────────────────────────────────────────────────

/** A box laid out in a row; next/og wants `display: flex` on everything. */
const Row = ({ children, style }: { children?: ReactNode; style?: CSSProperties }) => (
  <div style={{ display: "flex", alignItems: "center", ...style }}>{children}</div>
);
const Column = ({ children, style }: { children?: ReactNode; style?: CSSProperties }) => (
  <div style={{ display: "flex", flexDirection: "column", ...style }}>{children}</div>
);

/** An SVG drawing. */
function Svg({ markup, width, height }: { markup: string; width: number; height: number }) {
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- drawn into a PNG, never sent to a browser
  return <img src={`data:image/svg+xml;base64,${Buffer.from(markup).toString("base64")}`} width={width} height={height} />;
}
const shape = (viewBox: string, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${body}</svg>`;

/** Shirts of no club, for the pictures that would otherwise say something about one: a score, a price, a ban or a transfer experts made. */
const MADE_UP: Readonly<Record<string, Kit>> = {
  a: { base: "#6b3fa8", pattern: "sleeves", second: "#f2c51d" },
  b: { base: "#17a39a", pattern: "centre", second: "#fff" },
  c: { base: "#ff7a45", pattern: "trim", second: "#3b1f5e" },
  d: { base: "#fff", pattern: "stripes", second: "#6b3fa8" },
};

const Shirt = ({ club, size }: { club: string; size: number }) => <Svg markup={shirtSvg(MADE_UP[club] ?? KITS[club])} width={size} height={(size * 46) / 48} />;

/** A bar that stands for a name or a number. */
const Bar = ({ width, height = 16, color = C.track }: { width: number; height?: number; color?: string }) => (
  <Row style={{ width, height, borderRadius: height / 2, backgroundColor: color }} />
);

const triangle = (up: boolean) => shape("0 0 24 24", `<path d="${up ? "M12 4 22 20H2z" : "M12 20 2 4h20z"}" fill="${up ? C.brand : C.danger}"/>`);
const tick = shape("0 0 24 24", `<path d="m5 13 5 5L20 7" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`);

/** The armband. */
const Armband = ({ size = 40, style }: { size?: number; style?: CSSProperties }) => (
  <Row style={{ justifyContent: "center", width: size, height: size, borderRadius: size, backgroundColor: C.fg, color: "#fff", fontSize: size * 0.6, fontWeight: 900, ...style }}>
    C
  </Row>
);

/** The white card on the grass. */
const Card = ({ children, style }: { children: ReactNode; style?: CSSProperties }) => (
  <Column style={{ width: 468, height: 440, padding: 32, borderRadius: 40, backgroundColor: C.panel, color: C.fg, justifyContent: "space-between", ...style }}>
    {children}
  </Column>
);

/** A row of a list: a shirt, a bar for the name, and something at the end. */
const Line = ({ club, name, children }: { club: string; name: number; children: ReactNode }) => (
  <Row style={{ height: 82, borderRadius: 22, backgroundColor: C.sunk, padding: "0 22px", justifyContent: "space-between" }}>
    <Row>
      <Shirt club={club} size={54} />
      <Row style={{ marginLeft: 18 }}>
        <Bar width={name} height={18} />
      </Row>
    </Row>
    {children}
  </Row>
);

/** A fixture as a difficulty cell; null is a blank gameweek. */
function Cell({ difficulty, height = 78 }: { difficulty: number | null; height?: number }) {
  if (difficulty === null) return <Row style={{ width: 78, height, borderRadius: 18, border: `4px dashed ${C.track}` }} />;
  const [background, color] = difficulty <= 2 ? C.easy : difficulty === 3 ? C.medium : C.hard;
  return <Row style={{ width: 78, height, borderRadius: 18, justifyContent: "center", backgroundColor: background, color, fontSize: Math.min(34, height * 0.75), fontWeight: 900 }}>{difficulty}</Row>;
}

/** Clubs' runs of fixtures; an array in a run is a double gameweek. */
const Grid = ({ runs }: { runs: readonly (readonly [club: string, ...weeks: (number | null | readonly number[])[]])[] }) => (
  <Card>
    {runs.map(([club, ...weeks]) => (
      <Row key={club} style={{ justifyContent: "space-between" }}>
        <Shirt club={club} size={62} />
        {weeks.map((week, i) =>
          Array.isArray(week) ? (
            <Column key={i} style={{ height: 78, justifyContent: "space-between" }}>
              {week.map((d, n) => (
                <Cell key={n} difficulty={d} height={36} />
              ))}
            </Column>
          ) : (
            <Cell key={i} difficulty={week as number | null} />
          ),
        )}
      </Row>
    ))}
  </Card>
);

/** Rows of shirts on a pitch, the captain with the armband. */
const Pitch = ({ rows, captain }: { rows: readonly (readonly string[])[]; captain?: string }) => (
  <Card style={{ padding: 14 }}>
    <Column style={{ flex: 1, borderRadius: 28, backgroundColor: "#1a8a50", border: "4px solid #ffffff66", justifyContent: "space-around" }}>
      {rows.map((row, i) => (
        <Row key={i} style={{ justifyContent: "space-around" }}>
          {row.map((club) => (
            <Column key={club} style={{ alignItems: "center", position: "relative" }}>
              <Shirt club={club} size={72} />
              <Row style={{ marginTop: 6 }}>
                <Bar width={70} height={14} color="#ffffff" />
              </Row>
              {club === captain && <Armband size={32} style={{ position: "absolute", top: -6, right: -10 }} />}
            </Column>
          ))}
        </Row>
      ))}
    </Column>
  </Card>
);

const Pill = ({ children, background, color }: { children: ReactNode; background: string; color: string }) => (
  <Row style={{ padding: "8px 20px", borderRadius: 40, backgroundColor: background, color, fontSize: 28, fontWeight: 700 }}>{children}</Row>
);

/** Two players' figures against each other, the better one of each in green. */
const Versus = ({ clubs, rows }: { clubs: readonly [string, string]; rows: readonly (readonly [number, number])[] }) => (
  <Card>
    <Row style={{ justifyContent: "space-around" }}>
      {clubs.map((club) => (
        <Shirt key={club} club={club} size={118} />
      ))}
    </Row>
    {rows.map(([a, b], i) => (
      <Row key={i} style={{ justifyContent: "space-between" }}>
        <Row style={{ width: 190, justifyContent: "flex-end" }}>
          <Bar width={a} height={26} color={a > b ? C.brand : C.track} />
        </Row>
        <Row style={{ width: 190 }}>
          <Bar width={b} height={26} color={b > a ? C.brand : C.track} />
        </Row>
      </Row>
    ))}
  </Card>
);

const FULL_PITCH = [["ARS"], ["LIV", "MCI", "NEW", "AVL"], ["CHE", "TOT", "BHA", "CRY"], ["BRE", "EVE"]] as const;

// ─── The card of each picture ───────────────────────────────────────────────

const ART: Record<ShareImageId | "site", () => ReactNode> = {
  site: () => <Pitch rows={FULL_PITCH} captain="BRE" />,
  planner: () => (
    <Card>
      {(
        [
          ["Out", "NEW", false],
          ["In", "LIV", true],
        ] as const
      ).map(([word, club, up]) => (
        <Row key={word} style={{ height: 134, borderRadius: 28, padding: "0 28px", justifyContent: "space-between", backgroundColor: up ? C.soft : C.sunk }}>
          <Shirt club={club} size={92} />
          <Bar width={120} height={22} color={up ? "#a9d3b7" : C.track} />
          <Row style={{ fontSize: 40, fontWeight: 900, color: up ? C.brand : C.danger }}>{word}</Row>
        </Row>
      ))}
      <Row style={{ justifyContent: "space-between", padding: "0 8px", whiteSpace: "nowrap", fontSize: 32, fontWeight: 700 }}>
        <Row>Extra transfer</Row>
        <Row style={{ color: C.danger }}>−4 points</Row>
      </Row>
    </Card>
  ),
  captain: () => (
    <Card>
      {(
        [
          ["MCI", 150],
          ["CHE", 110],
          ["LIV", 130],
        ] as const
      ).map(([club, name]) => (
        <Row key={club} style={{ height: 114, borderRadius: 26, backgroundColor: C.sunk, padding: "0 26px", justifyContent: "space-between" }}>
          <Row>
            <Shirt club={club} size={80} />
            <Column style={{ marginLeft: 22 }}>
              <Bar width={name} height={20} />
              <Row style={{ marginTop: 14 }}>
                <Bar width={name * 0.6} height={14} />
              </Row>
            </Column>
          </Row>
          <Row style={{ width: 60, height: 60, borderRadius: 60, border: `4px dashed ${C.subtle}`, justifyContent: "center", color: C.subtle, fontSize: 34, fontWeight: 900 }}>C</Row>
        </Row>
      ))}
    </Card>
  ),
  compare: () => (
    <Versus
      clubs={["MCI", "BRE"]}
      rows={[
        [170, 120],
        [90, 150],
        [180, 140],
        [110, 60],
      ]}
    />
  ),
  rivals: () => (
    <Card>
      <Svg
        width={404}
        height={376}
        markup={shape(
          "0 0 404 376",
          `<g fill="none" stroke-width="2" stroke="${C.track}"><path d="M0 60H404M0 150H404M0 240H404M0 330H404"/></g>
           <g fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="10">
             <path stroke="${C.track}" d="M10 200 80 240 150 210 220 270 290 290 370 300"/>
             <path stroke="${C.amber}" d="M10 120 80 80 150 130 220 110 290 150 370 160"/>
             <path stroke="${C.brand}" d="M10 280 80 220 150 180 220 170 290 90 370 60"/>
           </g><circle cx="370" cy="300" r="14" fill="#9fb0a5"/><circle cx="370" cy="160" r="14" fill="${C.amber}"/><circle cx="370" cy="60" r="18" fill="${C.brand}"/>`,
        )}
      />
    </Card>
  ),
  chips: () => (
    <Card>
      {["Wildcard", "Free Hit", "Bench Boost", "Triple Captain"].map((chip, i) => (
        <Row key={chip} style={{ height: 82, borderRadius: 22, backgroundColor: C.sunk, padding: "0 26px", justifyContent: "space-between", fontSize: 34, fontWeight: 900, letterSpacing: -1 }}>
          <Row>{chip}</Row>
          <Bar width={[90, 60, 74, 48][i]} height={20} color={C.brand} />
        </Row>
      ))}
    </Card>
  ),
  season: () => (
    <Card>
      <Svg
        width={404}
        height={376}
        markup={shape(
          "0 0 404 376",
          [70, -40, 120, 30, -90, 150, 60, -30, 100]
            .map((v, i) => `<rect x="${i * 45 + 4}" y="${v > 0 ? 200 - v : 206}" width="32" height="${Math.abs(v)}" rx="8" fill="${v > 0 ? C.brand : C.danger}"/>`)
            .join("") + `<path d="M0 203H404" stroke="${C.fg}" stroke-width="4"/>`,
        )}
      />
    </Card>
  ),
  fixtures: () => (
    <Grid
      runs={[
        ["ARS", 2, 2, 3, 2],
        ["CHE", 4, 2, 2, 3],
        ["LIV", 3, 4, 2, 2],
        ["NEW", 4, 3, 5, 4],
      ]}
    />
  ),
  doubles: () => (
    <Grid
      runs={[
        ["MCI", 3, 2, [2, 4], 3],
        ["TOT", 2, null, 3, 4],
        ["BHA", 4, 3, [3, 2], 2],
        ["AVL", 3, null, 2, 3],
      ]}
    />
  ),
  players: () => (
    <Card>
      {(
        [
          ["MCI", 120, 118],
          ["BRE", 150, 96],
          ["CHE", 100, 84],
          ["ARS", 130, 60],
        ] as const
      ).map(([club, name, value]) => (
        <Line key={club} club={club} name={name}>
          <Row style={{ width: 120 }}>
            <Bar width={value} height={24} color={C.brand} />
          </Row>
        </Line>
      ))}
    </Card>
  ),
  prices: () => (
    <Card>
      {(
        [
          ["a", 130, true],
          ["b", 100, true],
          ["c", 140, false],
          ["d", 110, false],
        ] as const
      ).map(([club, name, up]) => (
        <Line key={club} club={club} name={name}>
          <Row style={{ fontSize: 34, fontWeight: 900, color: up ? C.brand : C.danger }}>
            <Row style={{ marginRight: 12 }}>
              <Svg markup={triangle(up)} width={26} height={26} />
            </Row>
            £0.1m
          </Row>
        </Line>
      ))}
    </Card>
  ),
  injuries: () => (
    <Card>
      {(
        [
          ["b", 100, "Out", C.hard],
          ["a", 80, "75%", ["#fff0c9", "#6b4300"]],
          ["d", 90, "Banned", C.hard],
          ["c", 80, "50%", ["#fff0c9", "#6b4300"]],
        ] as const
      ).map(([club, name, word, [background, color]]) => (
        <Line key={club} club={club} name={name}>
          <Pill background={background} color={color}>
            {word}
          </Pill>
        </Line>
      ))}
    </Card>
  ),
  live: () => (
    <Card>
      <Row style={{ justifyContent: "space-between" }}>
        <Shirt club="a" size={112} />
        <Row style={{ fontSize: 92, fontWeight: 900, letterSpacing: -4 }}>2–1</Row>
        <Shirt club="c" size={112} />
      </Row>
      {(
        [
          ["a", 120, "+3"],
          ["a", 90, "+2"],
          ["c", 110, "+1"],
        ] as const
      ).map(([club, name, bonus]) => (
        <Row key={bonus} style={{ justifyContent: "space-between", padding: "0 10px" }}>
          <Row>
            <Shirt club={club} size={48} />
            <Row style={{ marginLeft: 18 }}>
              <Bar width={name} height={18} />
            </Row>
          </Row>
          <Pill background={C.soft} color={C.brand}>
            {bonus}
          </Pill>
        </Row>
      ))}
    </Card>
  ),
  recaps: () => (
    <Card>
      <Row style={{ height: 176, borderRadius: 28, backgroundColor: C.soft, justifyContent: "space-around" }}>
        <Shirt club="NEW" size={118} />
        <Column>
          <Bar width={170} height={26} color={C.brand} />
          <Row style={{ marginTop: 18 }}>
            <Bar width={120} height={18} color="#a9d3b7" />
          </Row>
        </Column>
      </Row>
      <Row style={{ justifyContent: "space-between" }}>
        {(["BHA", "MCI"] as const).map((club) => (
          <Column key={club} style={{ width: 192, height: 176, borderRadius: 28, backgroundColor: C.sunk, alignItems: "center", justifyContent: "center" }}>
            <Shirt club={club} size={82} />
            <Row style={{ marginTop: 18 }}>
              <Bar width={110} height={18} />
            </Row>
          </Column>
        ))}
      </Row>
    </Card>
  ),
  experts: () => (
    <Card>
      {(
        [
          ["Captain", "a", 160],
          ["Bought", "b", 110],
          ["Sold", "c", 80],
        ] as const
      ).map(([word, club, share]) => (
        <Row key={word} style={{ height: 114, borderRadius: 26, backgroundColor: C.sunk, padding: "0 26px" }}>
          <Shirt club={club} size={80} />
          <Column style={{ marginLeft: 26 }}>
            <Row style={{ fontSize: 34, fontWeight: 900, letterSpacing: -1 }}>{word}</Row>
            <Row style={{ marginTop: 12, width: 230, height: 18, borderRadius: 9, backgroundColor: C.track }}>
              <Bar width={share} height={18} color={C.brand} />
            </Row>
          </Column>
        </Row>
      ))}
    </Card>
  ),
  briefing: () => (
    <Card>
      {["Injuries and bans", "Fixtures", "Price changes", "Captain"].map((item) => (
        <Row key={item} style={{ height: 82, borderRadius: 22, backgroundColor: C.sunk, padding: "0 22px" }}>
          <Row style={{ width: 48, height: 48, borderRadius: 48, backgroundColor: C.brand, justifyContent: "center" }}>
            <Svg markup={tick} width={30} height={30} />
          </Row>
          <Row style={{ marginLeft: 20, fontSize: 34, fontWeight: 700, letterSpacing: -1 }}>{item}</Row>
        </Row>
      ))}
    </Card>
  ),
};

const SITE_PICTURE = { title: "FPL stats and tools", line: "Fixtures, prices, live points and a transfer planner for Fantasy Premier League." };

/** The site's mark: the three bars of its icon (src/app/icon.svg). */
const MARK = shape(
  "0 0 32 32",
  `<rect width="32" height="32" rx="8" fill="#fff"/><path fill="${C.grass}" d="M6 17a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1zM14 13a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1zM22 7a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1z"/>`,
);

/** One share picture as a PNG. */
export async function shareImageResponse(id: ShareImageId | "site"): Promise<ImageResponse> {
  const { title, line } = id === "site" ? SITE_PICTURE : SHARE_IMAGES[id];
  const { width, height } = SITE_OG_IMAGE;
  return new ImageResponse(
    (
      <Row
        style={{
          width,
          height,
          padding: "0 64px",
          justifyContent: "space-between",
          fontFamily: "Geist",
          color: "#fff",
          backgroundColor: C.grass,
          backgroundImage: `linear-gradient(90deg, ${Array.from({ length: 8 }, (_, i) => `${i % 2 ? C.stripe : C.grass} ${i * 12.5}%, ${i % 2 ? C.stripe : C.grass} ${(i + 1) * 12.5}%`).join(", ")})`,
        }}
      >
        <Column style={{ width: 560, height: 440, justifyContent: "space-between" }}>
          <Row style={{ fontSize: 34, fontWeight: 700, letterSpacing: -0.5 }}>
            <Svg markup={MARK} width={52} height={52} />
            <Row style={{ marginLeft: 18 }}>{SITE_NAME}</Row>
          </Row>
          <Column>
            <Row style={{ fontSize: 80, fontWeight: 900, lineHeight: 1, letterSpacing: -3 }}>{title}</Row>
            <Row style={{ marginTop: 24, fontSize: 34, lineHeight: 1.3 }}>{line}</Row>
          </Column>
          <Row style={{ fontSize: 30, fontWeight: 700 }}>{domain}</Row>
        </Column>
        {ART[id]()}
      </Row>
    ),
    { width, height, fonts: await ogFonts() },
  );
}
