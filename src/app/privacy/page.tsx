import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { Card, md } from "@/components/features/matches/md";
import { ClearSaved } from "@/components/features/privacy/clear-saved";
import { Band } from "@/components/layout/band";
import { SAVED_ITEMS } from "@/lib/browser-storage";
import { privacyMetadata } from "@/lib/metadata";
import { FEEDBACK_ADDRESS, feedbackHref, PATHS } from "@/lib/site";
import { EVERGREEN_PAGE_DATES } from "@/lib/sitemap-dates";

// Every statement here is one the code or the provider's own documentation
// shows. When the code changes what it saves, sends or logs, change this page
// and its date (EVERGREEN_PAGE_DATES). test/privacy.test.ts watches the parts
// a test can: the saved keys, other storage, and what the API logs.

export const metadata: Metadata = privacyMetadata;

const changed = EVERGREEN_PAGE_DATES[PATHS.privacy];
const changedLabel = new Date(changed).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

const Text = ({ children }: { children: ReactNode }) => <div className="grid max-w-prose grid-cols-1 gap-3 text-base leading-normal text-fg2">{children}</div>;
const B = ({ children }: { children: ReactNode }) => <strong className="font-[650] text-fg">{children}</strong>;
const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className={PROSE_LINK_CLASS}>
    {children}
  </a>
);

export default function PrivacyPage() {
  const feedback = feedbackHref(FEEDBACK_ADDRESS);
  return (
    <div className={md.stack}>
      <Band
        title="Privacy"
        lead={
          <>
            <p>
              There are no accounts and no adverts here, and nothing in the site&apos;s code sets a cookie. What you save is kept in your own
              browser. An FPL team id goes to the site&apos;s server when you use one, and page visits are counted without cookies.
            </p>
            <p className="text-base">
              Last changed on <time dateTime={changed}>{changedLabel}</time>.
            </p>
          </>
        }
      />

      <Card id="saved" title="What is saved in your browser">
        <Text>
          <p>
            These are kept in this browser&apos;s own storage on this device, so your squad is there when you come back. The site has
            nowhere else to keep them: another phone or browser starts empty.
          </p>
        </Text>
        <ul className="mt-4 max-w-prose divide-y divide-row-line">
          {SAVED_ITEMS.map(({ key, what, where }) => (
            <li key={key} className="py-3">
              <p className="font-[650] text-fg">{what}</p>
              <p className="mt-0.5 text-sm text-subtle">
                {where}. Saved as <span className="break-words">{key}</span>
              </p>
            </li>
          ))}
        </ul>
      </Card>

      <Card id="clear" title="How to clear it">
        <Text>
          <p>
            This button removes everything in the list above from this browser. Clearing this site&apos;s data in your browser&apos;s
            settings does the same.
          </p>
          <p>
            If the site is on your iPhone&apos;s home screen, it keeps its own copy, apart from Safari&apos;s: open this page there to
            clear that one.
          </p>
        </Text>
        <ClearSaved />
      </Card>

      <Card id="team-id" title="When you use an FPL team id">
        <Text>
          <p>
            Your browser sends the team id, and the league you pick, to this site&apos;s server. The server asks Fantasy Premier League
            for that team or league and sends the answer back. FPL gets the numbers from our server, not from your browser. You are never
            asked for your FPL password or email.
          </p>
          <p>
            Your season and the Mini-league hub open the team or league you last used, so they send its numbers again each time you open
            them. Clear what is saved to stop that.
          </p>
          <p>
            <B>What the server keeps.</B> It holds FPL&apos;s answers in its memory and uses them again: most for 10 minutes to an hour, a
            finished gameweek&apos;s team for up to a week. To stop anyone flooding it, it also counts requests by internet (IP) address, a
            minute at a time. All of this is lost when the server restarts, and our code writes none of it to a file or a database.
          </p>
          <p>
            <B>What it writes down.</B> When FPL doesn&apos;t answer properly, the server logs the error and the FPL address it asked for,
            which has the team or league number in it. That line says nothing about who asked.
          </p>
          <p>Live scores and injury news come from the same server. Those requests carry nothing you typed or saved.</p>
        </Text>
      </Card>

      <Card id="visits" title="How visits are counted">
        <Text>
          <p>
            The site uses Cloudflare Web Analytics, a small script from Cloudflare that runs on each page. It reports which page was
            opened, the site that linked to it, the country, the type of device, the browser and operating system, and how fast the page
            loaded.
          </p>
          <p>
            Cloudflare says that it uses no cookies or browser storage for this, that it discards your IP address and doesn&apos;t use it
            to recognise you, and that it leaves out the part of an address after the question mark, which is where a squad link holds its
            players. Read{" "}
            <Out href="https://developers.cloudflare.com/web-analytics/">Cloudflare&apos;s own description</Out>. If you block the script,
            everything here still works.
          </p>
        </Text>
      </Card>

      <Card id="host" title="The company that hosts the site">
        <Text>
          <p>
            The site runs on Microsoft Azure. To send you a page, Azure&apos;s servers receive your IP address, the address you asked for
            and what your browser says about itself, as any web host&apos;s do. For a team id, a shared squad or a comparison, that address
            has the numbers in it. Microsoft may keep records of requests under its own rules: see the{" "}
            <Out href="https://privacy.microsoft.com/privacystatement">Microsoft privacy statement</Out>.
          </p>
        </Text>
      </Card>

      <Card id="links" title="What is in a link or picture you share">
        <Text>
          <p>
            <B>A squad link</B> holds the squad itself: the players, bench, captain, transfers, free transfers, bank and chip. Anyone with
            the link can see them. It doesn&apos;t hold your name or team id. A comparison or a filtered list has the players or filters
            in its address in the same way.
          </p>
          <p>
            <B>Your season&apos;s picture, the Mini-league hub&apos;s picture and the league recap</B> are made in your browser and go only
            where you send them. They can show team names, and the hub&apos;s picture shows your rivals&apos; team names from the league
            table, so look before you post one.
          </p>
          <p>
            <B>Links to other sites</B>, such as a creator&apos;s podcast or a calendar, take you to pages with their own rules. If you
            subscribe to the deadline calendar, your calendar app asks this site for the dates now and then.
          </p>
        </Text>
      </Card>

      {feedback && (
        <Card id="contact" title="Questions">
          <Text>
            <p>
              Ask about any of this, or report a mistake:{" "}
              <a href={feedback} className={PROSE_LINK_CLASS}>
                send feedback
              </a>
              .
            </p>
          </Text>
        </Card>
      )}
    </div>
  );
}
