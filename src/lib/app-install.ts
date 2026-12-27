// What a phone needs to put the site on its home screen: the manifest and the
// icons, all drawn from the site's own icon.svg at build time. There is no
// service worker: no browser needs one to install a site, and one that kept
// pages would show old prices, injuries and scores. Relative imports, not
// `@/`, so the Vitest tests can import it.

import type { MetadataRoute } from "next";
import { PATHS, SITE_DESCRIPTION, SITE_NAME } from "./site";

/** The grass at the top of every page, in each theme (--grass in globals.css, which neither a manifest nor a meta tag can read). */
export const THEME_COLOURS = { light: "#116b3d", dark: "#0d5532" } as const;

export interface AppIcon {
  path: string;
  /** Pixels, both ways. */
  size: number;
  /** As in icon.svg, or with the green to the edges for a phone that cuts its own shape. */
  shape: "own" | "square" | "maskable";
}

const icon = (name: string, size: number, shape: AppIcon["shape"]): AppIcon => ({ path: `/icons/${name}.png`, size, shape });

/** iPhones round the corners themselves, and paint any see-through part black. */
export const APPLE_ICON = icon("apple-touch-icon", 180, "square");
/** Android's: 192 and 512 are the sizes Chrome asks for. */
export const MANIFEST_ICONS = [
  icon("icon-192", 192, "own"),
  icon("icon-512", 512, "own"),
  icon("maskable-192", 192, "maskable"),
  icon("maskable-512", 512, "maskable"),
];
export const APP_ICONS = [APPLE_ICON, ...MANIFEST_ICONS];

/** A maskable icon can be cut down to a circle of 80% of its width: at this scale the bars' corners stay inside it. */
export const MASKABLE_SCALE = 0.8;

/** icon.svg in the shape a phone needs. */
export function iconSvg(source: string, shape: AppIcon["shape"]): string {
  if (shape === "own") return source;
  const parts = /^(<svg [^>]*viewBox="0 0 32 32"[^>]*>)<rect width="32" height="32" rx="8" (fill="#[0-9a-f]{6}")\/>(<path [^>]*\/>)<\/svg>\s*$/.exec(source);
  if (!parts) throw new Error("src/app/icon.svg is no longer a rounded 32 by 32 square with one path on it: update iconSvg in src/lib/app-install.ts");
  const [, open, fill, mark] = parts;
  const scale = shape === "maskable" ? MASKABLE_SCALE : 1;
  const shift = Number((16 * (1 - scale)).toFixed(3));
  return `${open}<rect width="32" height="32" ${fill}/><g transform="translate(${shift} ${shift}) scale(${scale})">${mark}</g></svg>`;
}

export function buildManifest(): MetadataRoute.Manifest {
  return {
    id: PATHS.home,
    name: SITE_NAME,
    short_name: SITE_NAME,
    description: SITE_DESCRIPTION,
    lang: "en-GB",
    start_url: PATHS.home,
    scope: PATHS.home,
    display: "standalone",
    theme_color: THEME_COLOURS.light,
    // Also the screen Android shows while the site opens: the grass suits both themes, where the page's own colour would flash white in the dark.
    background_color: THEME_COLOURS.light,
    categories: ["sports"],
    icons: MANIFEST_ICONS.map(({ path, size, shape }) => ({
      src: path,
      sizes: `${size}x${size}`,
      type: "image/png",
      purpose: shape === "maskable" ? "maskable" : "any",
    })),
  };
}
