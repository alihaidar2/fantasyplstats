import type { Metadata } from "next";
import Link from "next/link";
import { pageMetadata } from "@/lib/metadata";
import { TOOLS_PATHS } from "@/lib/stats/tools";

export const metadata: Metadata = pageMetadata({
  title: "FPL tools",
  description:
    "Free Fantasy Premier League tools: a squad and transfer planner that checks FPL's rules and hits, and a side-by-side player comparison.",
  path: TOOLS_PATHS.hub,
});

const TOOLS = [
  {
    href: TOOLS_PATHS.planner,
    kicker: "Planner",
    open: "Open the planner",
    title: "Squad and transfer planner",
    body: "Build a 15-player squad within £100.0m and 3 per club, pick your XI and captain, and plan transfers with their points cost and the fixtures ahead.",
  },
  {
    href: TOOLS_PATHS.compare,
    kicker: "Comparison",
    open: "Compare players",
    title: "Compare players",
    body: "Two to four players side by side: price, ownership, points, form, expected stats, per-90 figures, bonus, defensive contributions and fixtures.",
  },
] as const;

export default function ToolsPage() {
  return (
    <div className="flex flex-col gap-3 md:gap-4">
      <div>
        <h1 className="text-[22px] font-bold tracking-[-0.01em] md:text-2xl">FPL tools</h1>
        <p className="mt-1.5 max-w-prose text-sm leading-normal text-subtle">
          Interactive tools that run in your browser on the same FPL data as the rest of the site. They check the rules
          and do the sums; the decisions are yours.
        </p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 md:gap-4 xl:grid-cols-3">
        {TOOLS.map((tool) => (
          // The card's one link covers the whole card (its ::after), so the card is one tab stop and one big target.
          <li key={tool.href} className="panel relative flex flex-col p-4 hover:border-brand md:p-5">
            <p className="kicker">{tool.kicker}</p>
            <h2 className="mt-2 text-base font-semibold">{tool.title}</h2>
            <p className="mt-1 mb-3 text-sm leading-normal text-fg2">{tool.body}</p>
            <Link href={tool.href} className="more mt-auto after:absolute after:inset-0 after:rounded-[10px]">
              {tool.open} <span aria-hidden>→</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
