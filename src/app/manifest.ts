import type { MetadataRoute } from "next";
import { buildManifest } from "@/lib/app-install";

// Written to out/manifest.webmanifest, and linked from every page by Next.js.
// A static export only emits route handlers marked force-static.
export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return buildManifest();
}
