import type { MetadataRoute } from "next";
import { getCreatorCalls, getManagerTeams, getOpinions, getRecaps, getSnapshot, getTopManagersPage } from "@/lib/data";
import { buildTeamsPage } from "@/lib/manager-pages";
import { buildSitemap } from "@/lib/sitemap";

// Prerendered to out/sitemap.xml: a static export only emits route handlers
// marked force-static.
export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const teams = buildTeamsPage(getSnapshot(), getManagerTeams());
  return buildSitemap(getSnapshot(), getRecaps(), getCreatorCalls(), teams?.updated ?? null, teams?.lines.map((l) => l.id) ?? [], new Date(), getOpinions() !== null, getTopManagersPage()?.captured ?? null);
}
