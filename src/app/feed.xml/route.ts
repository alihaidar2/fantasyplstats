import { getCreatorCalls, getRecaps, getSnapshot } from "@/lib/data";
import { buildFeed } from "@/lib/feed";

// Prerendered to out/feed.xml: a static export only emits route handlers
// marked force-static. The host sets the content type from the extension
// (mimeTypes in public/staticwebapp.config.json); this header is for `next dev`.
export const dynamic = "force-static";

export function GET() {
  return new Response(buildFeed(getRecaps(), getCreatorCalls(), getSnapshot().generatedAt), {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
