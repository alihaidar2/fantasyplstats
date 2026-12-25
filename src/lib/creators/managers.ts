// The managers whose real teams the site follows: the creators whose calls it
// captures, plus other well-known managers with strong records. All of them
// publish their teams under these names, and each entry id was checked against
// the team it opens.
//
// FPL gives every team a new entry id each season: refresh these every August
// (Scout's "The Great and The Good" articles link the current ones).

import { CREATORS } from "./sources";

/**
 * The season the entry ids below (and CREATORS' `fplEntryId`) belong to. In
 * any other season the same numbers are strangers' teams, so fetch:managers
 * fetches nothing until the ids and this have been updated.
 */
export const MANAGER_IDS_SEASON = "2026-27";

export interface TrackedManager {
  /** Stable slug, the creator's id when they are one. */
  id: string;
  /** The name they publish under. */
  name: string;
  /** 2026/27 FPL entry id. */
  entryId: number;
  /** Set when their podcast calls are captured too (CREATORS). */
  creatorId?: string;
}

const OTHERS: readonly TrackedManager[] = [
  { id: "az", name: "Az (FPL BlackBox)", entryId: 246 },
  { id: "mark-sutherns", name: "Mark Sutherns", entryId: 252 },
  { id: "ben-crellin", name: "Ben Crellin", entryId: 53517 },
  { id: "fabio-borges", name: "Fábio Borges", entryId: 3718868 },
  { id: "tom-dollimore", name: "Tom Dollimore", entryId: 179777 },
  { id: "elevenify", name: "Elevenify", entryId: 2076855 },
  { id: "thomas-bronsby", name: "Thomas Brønsby", entryId: 2712 },
  { id: "huss-e", name: "Huss E", entryId: 22493 },
  { id: "andrew-mckinnon", name: "Andrew McKinnon", entryId: 33058 },
  { id: "ben-mccrum", name: "Ben McCrum", entryId: 201 },
  { id: "andy-north", name: "Andy North", entryId: 2325 },
  { id: "simon-march", name: "Simon March", entryId: 5593 },
  { id: "greyhead", name: "Greyhead", entryId: 134817 },
  { id: "fpl-milanista", name: "FPL Milanista", entryId: 2570 },
  { id: "abinav-c", name: "Abinav C", entryId: 806 },
  { id: "john-walsh", name: "John Walsh", entryId: 1519295 },
  { id: "fpl-surgery-iceman", name: "Iceman (FPL Surgery)", entryId: 2195 },
  { id: "fpl-editor", name: "FPL Editor", entryId: 753000 },
  { id: "holly-shand", name: "Holly Shand", entryId: 70063 },
];

export const MANAGERS: readonly TrackedManager[] = [
  ...CREATORS.flatMap((c): TrackedManager[] =>
    c.fplEntryId ? [{ id: c.id, name: c.name, entryId: c.fplEntryId, creatorId: c.id }] : [],
  ),
  ...OTHERS,
];

export function managerById(id: string): TrackedManager | undefined {
  return MANAGERS.find((m) => m.id === id);
}
