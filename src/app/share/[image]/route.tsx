import { shareImageResponse } from "@/lib/og";
import { SHARE_IMAGE_IDS, type ShareImageId } from "@/lib/share-images";

// The main pages' share pictures, prerendered to out/share/<page>.png. A route
// handler rather than Next's opengraph-image files, whose dynamic ones are
// written without a file extension, so the host couldn't tell they are PNGs.
export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return SHARE_IMAGE_IDS.map((id) => ({ image: `${id}.png` }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ image: string }> }) {
  const { image } = await params;
  return shareImageResponse(image.replace(/\.png$/, "") as ShareImageId);
}
