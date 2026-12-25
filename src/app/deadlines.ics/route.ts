import { getSnapshot } from "@/lib/data";
import { buildDeadlineCalendar } from "@/lib/deadline-calendar";
import { seasonOf } from "@/lib/recap/context";

// Prerendered to out/deadlines.ics, like feed.xml: the host sets the content
// type from the extension (mimeTypes in public/staticwebapp.config.json); this
// header is for `next dev`.
export const dynamic = "force-static";

export function GET() {
  const snapshot = getSnapshot();
  const { bootstrap, deadlineSeen, generatedAt } = snapshot;
  return new Response(buildDeadlineCalendar({ season: seasonOf(snapshot), events: bootstrap.events, deadlineSeen, now: generatedAt }), {
    headers: { "Content-Type": "text/calendar; charset=utf-8" },
  });
}
