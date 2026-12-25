// The published recaps with what checking them needs: a name dictionary made
// from the recorded gameweek's players and the names in their own evidence.

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { checkRecap, type CheckOptions } from "../../src/lib/recap/checker";
import type { NameEntry } from "../../src/lib/recap/context";
import { createNameIndex } from "../../src/lib/recap/names";
import { cardRecapSchema, type CardRecap, type CheckReport, type RecapDraft } from "../../src/lib/recap/recap";
import { loadContext } from "./helpers";

const DIRS = [path.join(__dirname, "../../content/recaps/2026-27"), path.join(__dirname, "../fixtures/recaps/2026-27")];

/**
 * The gameweeks these tests read. Later recaps are left out on purpose: a recap
 * is published through its own pull request, and a gap in the checker (or a
 * name these fixtures don't know) must not stop a true one. Raise it by hand.
 */
const LAST_GAMEWEEK = 16;

export interface Published {
  /** "content gw16" */
  name: string;
  recap: CardRecap;
  options: CheckOptions;
}

/** The players a recap's evidence names, for those signed since the recorded gameweek. */
function namesIn(value: unknown, found: Map<number, NameEntry>): void {
  if (Array.isArray(value)) return value.forEach((v) => namesIn(v, found));
  if (typeof value !== "object" || value === null) return;
  const row = value as Record<string, unknown>;
  if (typeof row.player === "string" && typeof row.ref === "string") {
    const id = Number(row.ref.slice(1));
    const known = found.get(id);
    if (!known || known.kind !== "player" || known.webName !== row.player) {
      const full = typeof row.fullName === "string" ? row.fullName : row.player;
      const [first, ...rest] = full.split(" ");
      found.set(id, { kind: "player", id, webName: row.player, knownName: "", firstName: rest.length ? first : "", secondName: rest.join(" ") || full });
    }
  }
  Object.values(row).forEach((v) => namesIn(v, found));
}

export function loadPublished(): Published[] {
  const base = loadContext(4).names;
  return DIRS.flatMap((dir, i) =>
    readdirSync(dir)
      .filter((f) => Number(/^gw(\d+)\.json$/.exec(f)?.[1] ?? Infinity) <= LAST_GAMEWEEK)
      .sort()
      .map((file) => {
        const recap = cardRecapSchema.parse(JSON.parse(readFileSync(path.join(dir, file), "utf8")));
        const players = new Map(base.flatMap((n) => (n.kind === "player" ? [[n.id, n] as [number, NameEntry]] : [])));
        namesIn(recap.evidence.map((e) => e.result), players);
        const nameEntries = [...base.filter((n) => n.kind !== "player"), ...players.values()];
        return {
          name: `${i === 0 ? "content" : "fixture"} ${file.slice(0, -5)}`,
          recap,
          options: { season: recap.season, gameweek: recap.gameweek, evidence: recap.evidence, names: createNameIndex(nameEntries), nameEntries },
        };
      }),
  );
}

export const draftOf = (recap: CardRecap): RecapDraft => structuredClone({ headline: recap.headline, cards: recap.cards });

/** The recap checked with one thing changed. */
export function checkWith({ recap, options }: Published, edit: (draft: RecapDraft) => void = () => {}): CheckReport {
  const draft = draftOf(recap);
  edit(draft);
  return checkRecap(draft, options);
}
