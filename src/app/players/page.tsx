import type { Metadata } from "next";
import { HubNav } from "@/components/features/players-hub/hub-ui";
import { PlayersDataTable } from "@/components/features/players/players-data-table";
import { packPlayers } from "@/components/features/players/players-table-data";
import { Card } from "@/components/ui/card";
import { getSnapshot } from "@/lib/data";
import { buildPlayerRows } from "@/lib/fpl";
import { playersMetadata } from "@/lib/metadata";
import { PATHS } from "@/lib/site";

export const metadata: Metadata = playersMetadata;

export default function PlayersPage() {
  const packed = packPlayers(buildPlayerRows(getSnapshot().bootstrap));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <HubNav current={PATHS.players} />
      <h1 className="mb-4 text-2xl font-semibold text-gray-900 dark:text-white">
        Player statistics
      </h1>
      <Card className="rounded-xl border border-line">
        <PlayersDataTable packed={packed} />
      </Card>
    </div>
  );
}
