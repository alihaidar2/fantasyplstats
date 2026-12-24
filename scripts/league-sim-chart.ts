// The calibration chart in docs/league-simulator.md: stated chance against how
// often it happened, one panel per set of test leagues. A static SVG on a
// white card, so it reads the same on a light or dark page.

import type { Calibration, EvalReport } from "./league-sim-eval";

const SERIES = [
  { target: "win", label: "Winning the league", colour: "#257de0" },
  { target: "above", label: "Finishing above a rival", colour: "#f47230" },
] as const;
/** Bins with fewer forecasts than this are left off: one league can move them anywhere. */
const MIN_FORECASTS = 200;
const INK = "#191919";
const MUTED = "#666666";
const GRID = "#e6e6e6";

export function calibrationChart(report: EvalReport): string {
  const size = 300;
  const left = 56;
  const top = 96;
  const gap = 84;
  const width = left + size * 2 + gap + 28;
  const height = top + size + 62;
  const panels = [
    { set: "squads", title: `Leagues with squads (${report.teams.squads} test teams)` },
    { set: "histories", title: `Points only (${report.teams.histories.toLocaleString("en-GB")} test teams)` },
  ] as const;
  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="t d" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif">`,
    `<title id="t">League simulator calibration</title>`,
    `<desc id="d">Stated chance against how often it happened on the test half. Points on the diagonal are perfectly calibrated.</desc>`,
    `<rect width="${width}" height="${height}" rx="12" fill="#ffffff"/>`,
    `<text x="${left}" y="28" font-size="16" font-weight="650" fill="${INK}">When the simulator says 30%, does it happen 30% of the time?</text>`,
  );
  // Legend: a marker and a name each.
  let legendX = left;
  SERIES.forEach((s, k) => {
    out.push(marker(k, legendX + 5, 46, s.colour), `<text x="${legendX + 16}" y="50" font-size="12" fill="${MUTED}">${s.label}</text>`);
    legendX += 30 + s.label.length * 6.6;
  });
  out.push(`<line x1="${legendX}" y1="46" x2="${legendX + 22}" y2="46" stroke="${MUTED}" stroke-dasharray="4 4"/>`, `<text x="${legendX + 28}" y="50" font-size="12" fill="${MUTED}">Perfect</text>`);

  panels.forEach((panel, p) => {
    const x0 = left + p * (size + gap);
    const x = (v: number) => x0 + v * size;
    const y = (v: number) => top + (1 - v) * size;
    out.push(`<text x="${x0}" y="${top - 12}" font-size="13" font-weight="600" fill="${INK}">${panel.title}</text>`);
    for (let tick = 0; tick <= 4; tick++) {
      const v = tick / 4;
      out.push(
        `<line x1="${x(0)}" y1="${y(v)}" x2="${x(1)}" y2="${y(v)}" stroke="${GRID}"/>`,
        `<line x1="${x(v)}" y1="${y(0)}" x2="${x(v)}" y2="${y(1)}" stroke="${GRID}"/>`,
        `<text x="${x(0) - 8}" y="${y(v) + 4}" font-size="12" text-anchor="end" fill="${MUTED}">${100 * v}%</text>`,
        `<text x="${x(v)}" y="${y(0) + 18}" font-size="12" text-anchor="middle" fill="${MUTED}">${100 * v}%</text>`,
      );
    }
    out.push(`<line x1="${x(0)}" y1="${y(0)}" x2="${x(1)}" y2="${y(1)}" stroke="${MUTED}" stroke-dasharray="4 4"/>`);
    out.push(`<text x="${x(0.5)}" y="${y(0) + 40}" font-size="12" text-anchor="middle" fill="${MUTED}">Stated chance</text>`);
    if (p === 0) out.push(`<text transform="translate(14 ${y(0.5)}) rotate(-90)" font-size="12" text-anchor="middle" fill="${MUTED}">How often it happened</text>`);
    SERIES.forEach((s, k) => {
      const bins = (report.results[panel.set][s.target].calibration as Calibration).bins.filter((b) => b.count >= MIN_FORECASTS);
      out.push(`<polyline fill="none" stroke="${s.colour}" stroke-width="2" stroke-linejoin="round" points="${bins.map((b) => `${x(b.stated).toFixed(1)},${y(b.observed).toFixed(1)}`).join(" ")}"/>`);
      for (const b of bins)
        out.push(`<g><title>${s.label}: said ${(100 * b.stated).toFixed(0)}%, happened ${(100 * b.observed).toFixed(0)}% (${b.count.toLocaleString("en-GB")} forecasts)</title>${marker(k, x(b.stated), y(b.observed), s.colour)}</g>`);
    });
  });
  out.push(`</svg>`);
  return out.join("\n") + "\n";
}

/** Circles for the first series and squares for the second, ringed in white so overlaps stay readable. */
function marker(series: number, cx: number, cy: number, colour: string): string {
  return series === 0
    ? `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5" fill="${colour}" stroke="#ffffff" stroke-width="2"/>`
    : `<rect x="${(cx - 4.5).toFixed(1)}" y="${(cy - 4.5).toFixed(1)}" width="9" height="9" rx="1.5" fill="${colour}" stroke="#ffffff" stroke-width="2"/>`;
}
