// Small pieces shared by the league table and the club pages. Server
// components with no hooks: they ship no client JavaScript.

import { Form } from "@/components/features/matches/md";
import { cn } from "@/lib/utils";
import { badgeUrl, describeForm, type Outcome } from "@/lib/stats/teams";

/** The last five results, oldest first (the newest is ringed), read out whole to screen readers. */
export function FormGuide({ form, onBand }: Readonly<{ form: readonly Outcome[]; onBand?: boolean }>) {
  return <Form form={form} label={describeForm(form)} onBand={onBand} />;
}

/**
 * The club's badge from the Premier League's CDN. Decorative next to the name.
 * The league table and the club pages show the club's shirt instead; the recap
 * cards still use this.
 */
export function ClubBadge({ code, size = 20, className }: { code: number; size?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static export: no image optimizer
    <img
      src={badgeUrl(code)}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      className={cn("shrink-0", className)}
      style={{ width: size, height: size }}
    />
  );
}
