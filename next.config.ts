import type { NextConfig } from "next";
import { CHIP_SEARCH_SHOWN } from "./src/lib/stats/chip-benchmarks";

const nextConfig: NextConfig = {
  // Publish the whole site as static files in out/, built from the FPL
  // snapshot that `npm run fetch` writes to .data/.
  output: "export",
  // Emit players/1/index.html rather than players/1.html: Azure Static Web
  // Apps serves both /players/1 and /players/1/ from a folder's index.html.
  trailingSlash: true,
  // There is no image optimization server in a static export.
  images: { unoptimized: true },
  // The chip planner's one switch (src/lib/stats/chip-benchmarks.ts), handed to the bundler as text: only a
  // value known while bundling lets it leave the searched cards and their Web Worker out of the build.
  env: { CHIP_SEARCH_SHOWN: String(CHIP_SEARCH_SHOWN) },
};

export default nextConfig;
