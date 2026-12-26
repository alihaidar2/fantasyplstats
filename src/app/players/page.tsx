import type { Metadata } from "next";
import { PlayersDataTable } from "@/components/features/players/players-data-table";
import { packPlayers } from "@/components/features/players/players-table-data";
import { PAGE_SIZE_SCRIPT } from "@/components/features/players/players-table-rows";
import { getOpinions, getSnapshot } from "@/lib/data";
import { buildPlayerRows } from "@/lib/fpl";
import { playersMetadata } from "@/lib/metadata";
import { seasonOf } from "@/lib/recap/context";
import { buildClubs } from "@/lib/stats/teams";

export const metadata: Metadata = playersMetadata;

export default function PlayersPage() {
  const snapshot = getSnapshot();
  const { bootstrap } = snapshot;
  const packed = packPlayers(buildPlayerRows(bootstrap));
  // Club names for the club filter and slugs for the links to club pages; the rows carry only the codes.
  const slugs = new Map(buildClubs(bootstrap.teams).map((c) => [c.id, c.slug]));
  const clubs = Object.fromEntries(bootstrap.teams.map((t) => [t.short_name, [t.name, slugs.get(t.id)!] as const]));

  return (
    <>
      {/* Holds the room for a saved rows-per-page choice before the first paint (see players-table-rows.ts). */}
      <script dangerouslySetInnerHTML={{ __html: PAGE_SIZE_SCRIPT }} />
      <PlayersDataTable packed={packed} clubs={clubs} opinions={getOpinions() !== null} season={seasonOf(snapshot)} builtAt={snapshot.generatedAt} deadline={bootstrap.events.find((e) => e.is_next)?.deadline_time ?? null} />
    </>
  );
}
