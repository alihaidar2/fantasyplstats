// A gameweek's creator calls as Markdown, for the pull request that proposes them
// (PLAN.md step 7b) and for anyone reading the file.

import type { CreatorCall, CreatorCallsFile } from "./calls";
import { CREATORS } from "./sources";

const names = (players: readonly { name: string }[]) => players.map((p) => p.name).join(", ") || "none";
const CHIP_NAMES: Record<string, string> = {
  none: "none",
  wildcard: "Wildcard",
  freehit: "Free Hit",
  bboost: "Bench Boost",
  "3xc": "Triple Captain",
};

/** "|" would break a table cell, and a newline would end the row. */
const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim();

function creatorName(id: string): string {
  return CREATORS.find((c) => c.id === id)?.name ?? id;
}

/** The most-mentioned players among the calls, most first, ties by name. */
function tally(calls: readonly CreatorCall[], pick: (c: CreatorCall) => readonly { id: number; name: string }[]): string {
  const counts = new Map<number, { name: string; n: number }>();
  for (const call of calls) {
    for (const p of pick(call)) {
      const entry = counts.get(p.id) ?? { name: p.name, n: 0 };
      entry.n += 1;
      counts.set(p.id, entry);
    }
  }
  const top = [...counts.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, 5);
  return top.map((e) => `${e.name} (${e.n})`).join(", ") || "none";
}

/**
 * The calls as a summary, a table and the quotes behind them. `missing`
 * lists creators with no team episode yet, by id.
 */
export function callsToText(file: CreatorCallsFile, missing: readonly string[] = []): string {
  const lines: string[] = [];
  const final = file.calls.filter((c) => c.status === "final").length;
  lines.push(
    `Creator calls for Gameweek ${file.gameweek} (${file.season}), deadline ${file.deadline.replace("T", " ").slice(0, 16)} UTC.`,
    `${file.calls.length} creator${file.calls.length === 1 ? "" : "s"} (${final} final, ${file.calls.length - final} provisional), read by ${file.model}.`,
    "",
    `- Most bought: ${tally(file.calls, (c) => c.transfersIn)}`,
    `- Most sold: ${tally(file.calls, (c) => c.transfersOut)}`,
    `- Captains: ${tally(file.calls, (c) => (c.captain ? [c.captain] : []))}`,
    "",
    "| Creator | Status | Out | In | Captain | Chip | Notes |",
    "|---|---|---|---|---|---|---|",
  );
  for (const call of file.calls) {
    lines.push(
      `| ${cell(creatorName(call.creatorId))} | ${call.status} | ${cell(names(call.transfersOut))} | ${cell(names(call.transfersIn))} | ${cell(
        call.captain?.name ?? "not stated",
      )} | ${call.chip === null ? "not stated" : CHIP_NAMES[call.chip]} | ${cell(call.notes)} |`,
    );
  }
  if (missing.length) {
    lines.push("", `No team episode yet: ${missing.map(creatorName).join(", ")}.`);
  }
  lines.push("", "<details><summary>Quotes and episodes</summary>", "");
  for (const call of file.calls) {
    lines.push(`**${creatorName(call.creatorId)}**: [${cell(call.episode.title).replace(/[[\]]/g, "\\$&")}](${call.episode.url})`);
    for (const q of call.evidence) lines.push(`- ${q.at}: "${cell(q.text)}"`);
    lines.push("");
  }
  lines.push("</details>", "", "Read the calls against the quotes, then merge to keep them. Quotes come from a machine transcript, so names can be misspelled.");
  return `${lines.join("\n")}\n`;
}
