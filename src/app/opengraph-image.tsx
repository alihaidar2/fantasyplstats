import { shareImageResponse } from "@/lib/og";
import { SITE_OG_IMAGE } from "@/lib/site";

// The site's own share image, rendered at build time: the home page's, and
// every page's that has none of its own (src/lib/share-images.ts).
// `output: "export"` requires image routes to be marked static explicitly.
export const dynamic = "force-static";
export const alt = SITE_OG_IMAGE.alt;
export const size = { width: SITE_OG_IMAGE.width, height: SITE_OG_IMAGE.height };
export const contentType = SITE_OG_IMAGE.type;

// Without this, the static export writes the image to out/opengraph-image with
// no extension, and Azure Static Web Apps picks Content-Type from the
// extension. The id becomes the last URL segment, so the file is written to
// out/opengraph-image/og.png, which is SITE_OG_IMAGE.url.
export function generateImageMetadata() {
  return [{ id: "og.png", alt, size, contentType }];
}

export default function Image() {
  return shareImageResponse("site");
}
