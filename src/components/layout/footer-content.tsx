"use client";

// The footer's markup. A client component only to keep pages small: Next.js
// writes the layout into every page's payloads, so the footer's elements go in
// one shared script instead and each page carries just the two props. The text
// is still in the HTML.

import { IntentLink } from "@/components/common/intent-link";
import { FEED_PATH, FEEDBACK_ADDRESS, feedbackHref, FOOTER_DISCLAIMER, PATHS } from "@/lib/site";

const LINK = "hover:text-fg hover:underline";
const feedback = feedbackHref(FEEDBACK_ADDRESS);

export default function FooterContent({ generatedAt, updated }: Readonly<{ generatedAt: string; updated: string }>) {
  return (
    <footer className="mt-auto border-t border-row-line text-sm text-subtle">
      {/* The same centred column as the page container (.page in globals.css), so the footer lines up with the page. */}
      <div className="wrap flex flex-wrap gap-x-7 gap-y-1 pt-7 pb-9">
        <p>
          Data from the FPL API, updated <time dateTime={generatedAt}>{updated}</time>
        </p>
        <p>{FOOTER_DISCLAIMER}</p>
        <p>
          <a href="https://www.haidartechsolutions.com" target="_blank" rel="noopener noreferrer" className={LINK}>
            Built by Haidar Tech Solutions
          </a>
        </p>
        {/* Not in an installed site, which would open the feed's code with no bar to close it by. */}
        <p className="installed:hidden">
          <a href={FEED_PATH} className={LINK}>
            RSS feed
          </a>
        </p>
        <p>
          <IntentLink href={PATHS.privacy} className={LINK}>
            Privacy
          </IntentLink>
        </p>
        {feedback && (
          <p>
            <a href={feedback} className={LINK}>
              Send feedback
            </a>
          </p>
        )}
        <p>© {generatedAt.slice(0, 4)} FPL Stats</p>
        {/* How to install the site: here for whoever looks, and never a pop-up. */}
        <details className="basis-full installed:hidden">
          <summary className="w-fit cursor-pointer py-2 hover:text-fg">Add FPL Stats to your phone</summary>
          <ul className="grid max-w-prose gap-2 pt-1 pb-2">
            <li>
              <b className="font-[650] text-fg">iPhone:</b> in Safari, tap Share (it can be behind the three dots), then Add to Home Screen.
              Leave Open as Web App on. It starts with nothing saved, so import your team there once.
            </li>
            <li>
              <b className="font-[650] text-fg">Android:</b> in Chrome, tap the three dots, then Add to Home screen, then Install.
            </li>
          </ul>
        </details>
      </div>
    </footer>
  );
}
