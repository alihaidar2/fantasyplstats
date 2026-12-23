import type { Metadata } from "next";
import { PlayersDataTable } from "@/components/features/players/players-data-table";
import { packPlayers } from "@/components/features/players/players-table-data";
import { getOpinions, getSnapshot } from "@/lib/data";
import { buildPlayerRows } from "@/lib/fpl";
import { playersMetadata } from "@/lib/metadata";

export const metadata: Metadata = playersMetadata;

export default function PlayersPage() {
  const { bootstrap } = getSnapshot();
  const packed = packPlayers(buildPlayerRows(bootstrap));
  // Full club names for the club filter; the rows carry only the short ones.
  const clubs = Object.fromEntries(bootstrap.teams.map((t) => [t.short_name, t.name]));

  return <PlayersDataTable packed={packed} clubs={clubs} opinions={getOpinions() !== null} />;
}
