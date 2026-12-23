import { shirtSprite } from "@/lib/shirts";

// The clubs' shirts, prerendered to out/shirts.svg: one file for the whole
// site, which <Shirt> points at with <use>. A static export only emits route
// handlers marked force-static; the host sets the content type from the
// extension, and this header is for `next dev`.
export const dynamic = "force-static";

export function GET() {
  return new Response(shirtSprite(), { headers: { "Content-Type": "image/svg+xml; charset=utf-8" } });
}
