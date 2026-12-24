import type { Metadata } from "next";
import { HubPage } from "@/components/features/players-hub/hub-ui";
import { Watchlist } from "@/components/features/watchlist/watchlist";
import { getSnapshot } from "@/lib/data";
import { watchlistMetadata } from "@/lib/metadata";
import { PATHS } from "@/lib/site";

export const metadata: Metadata = watchlistMetadata;

/** The visitor's own list, so the page is built empty: the list is in their browser, and the figures in /tools/data.json. */
export default function WatchlistPage() {
  return (
    <HubPage
      path={PATHS.watchlist}
      title="Your watchlist"
      intro="The players you've starred, and what has changed since. The list is kept in this browser only: no account, and nobody else sees it."
    >
      <Watchlist version={getSnapshot().generatedAt} />
    </HubPage>
  );
}
