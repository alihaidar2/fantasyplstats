import type { Metadata } from "next";
import { HubNav } from "@/components/features/players-hub/hub-ui";
import { PlayersDataTable } from "@/components/features/players/players-data-table";
import { packPlayers } from "@/components/features/players/players-table-data";
import { Card } from "@/components/ui/card";
import { getSnapshot } from "@/lib/data";
import { buildPlayerRows } from "@/lib/fpl";
import { playersMetadata } from "@/lib/metadata";
import { PATHS } from "@/lib/site";
import { Band } from "@/components/layout/band";

export const metadata: Metadata = playersMetadata;

export default function PlayersPage() {
  const packed = packPlayers(buildPlayerRows(getSnapshot().bootstrap));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Band title="Player statistics" lead="Every player in the game. Pick a column to sort, or search by name." />
      <HubNav current={PATHS.players} />
      <Card className="rounded-xl border border-line">
        <PlayersDataTable packed={packed} />
      </Card>
    </div>
  );
}
