import Link from "next/link";
import { CARD, SECTION } from "@/components/features/home/home-dashboard";
import { PATHS, SITE_NAME, SITE_OTHER_NAME, SITE_URL } from "@/lib/site";

/**
 * The end of the home page: what the site is, in words, with its name as
 * people type it. The rest of the page is about the gameweek, so nothing else
 * on it says so.
 */
export function AboutSite() {
  return (
    <section aria-labelledby="about" className={SECTION}>
      <div className={CARD}>
        <h2 id="about" className="kicker">
          About {SITE_NAME}
        </h2>
        <p className="mt-1.5 max-w-prose text-[15.5px] text-fg2">
          {`${SITE_OTHER_NAME}, at ${new URL(SITE_URL).host}, is a free site of stats and tools for Fantasy Premier League managers.`} The figures
          come from FPL&apos;s public data and are updated through the day. There is no account to make. Three things worth
          checking before a deadline:{" "}
          <Link href={PATHS.availability} prefetch={false} className="font-[650] text-brand hover:underline">
            who is injured
          </Link>
          ,{" "}
          <Link href={PATHS.suspensions} prefetch={false} className="font-[650] text-brand hover:underline">
            who is suspended
          </Link>{" "}
          and{" "}
          <Link href={PATHS.schedule} prefetch={false} className="font-[650] text-brand hover:underline">
            which clubs play twice or not at all
          </Link>
          .
        </p>
      </div>
    </section>
  );
}
