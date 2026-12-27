import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { APPLE_ICON, buildManifest, iconSvg, MANIFEST_ICONS, MASKABLE_SCALE, THEME_COLOURS } from "../src/lib/app-install";
import { rootMetadata, rootViewport } from "../src/lib/metadata";

const APP = join(__dirname, "..", "src", "app");
const css = readFileSync(join(APP, "globals.css"), "utf8");
const icon = readFileSync(join(APP, "icon.svg"), "utf8");

describe("the web app manifest", () => {
  const manifest = buildManifest();

  it("has what Chrome and Safari need to install the site", () => {
    expect(manifest).toMatchObject({ name: "FPL Stats", short_name: "FPL Stats", id: "/", start_url: "/", scope: "/", display: "standalone" });
    expect(manifest.description).toBeTruthy();
    // Longer names are cut under an icon.
    expect(manifest.short_name!.length).toBeLessThanOrEqual(12);
    for (const purpose of ["any", "maskable"]) {
      expect(manifest.icons!.filter((i) => i.purpose === purpose).map((i) => i.sizes)).toEqual(["192x192", "512x512"]);
    }
  });

  it("uses the grass of the design, which it can't read from the stylesheet", () => {
    const grass = [...css.matchAll(/--grass: (#[0-9a-f]{6});/g)].map((m) => m[1]);
    expect(new Set(grass)).toEqual(new Set([THEME_COLOURS.light, THEME_COLOURS.dark]));
    expect(grass[0]).toBe(THEME_COLOURS.light);
    expect(manifest.theme_color).toBe(THEME_COLOURS.light);
    expect(rootViewport.themeColor).toEqual([
      { media: "(prefers-color-scheme: light)", color: THEME_COLOURS.light },
      { media: "(prefers-color-scheme: dark)", color: THEME_COLOURS.dark },
    ]);
  });

  it("gives iPhones their own icon", () => {
    expect(rootMetadata.icons).toMatchObject({ icon: { url: "/icon.svg" }, apple: { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" } });
    expect(APPLE_ICON.shape).toBe("square");
  });
});

describe("the icons, drawn from icon.svg", () => {
  it("keeps the site's own shape where nothing cuts it", () => {
    expect(iconSvg(icon, "own")).toBe(icon);
  });

  it("fills the square where a phone cuts its own shape", () => {
    for (const shape of ["square", "maskable"] as const) {
      const svg = iconSvg(icon, shape);
      expect(svg).not.toContain("rx=");
      expect(svg).toContain(`<rect width="32" height="32" fill="${THEME_COLOURS.light}"/>`);
      expect(svg).toContain(/<path [^>]*>/.exec(icon)![0]);
    }
  });

  it("keeps the bars inside the circle a maskable icon can be cut to", () => {
    // The bars reach from 6 to 26 of 32, so their far corners are this far from the middle.
    const corner = Math.hypot(10, 10) * MASKABLE_SCALE;
    expect(corner).toBeLessThan(0.4 * 32);
    expect(iconSvg(icon, "maskable")).toContain("translate(3.2 3.2) scale(0.8)");
    expect(MANIFEST_ICONS.some((i) => i.shape === "maskable")).toBe(true);
  });

  it("stops if icon.svg becomes something it can't reshape", () => {
    expect(() => iconSvg("<svg><circle/></svg>", "maskable")).toThrow(/icon\.svg/);
  });
});

describe("no service worker", () => {
  it("is registered or built", () => {
    const layout = readFileSync(join(APP, "layout.tsx"), "utf8");
    expect(layout).not.toMatch(/serviceWorker/);
  });
});
