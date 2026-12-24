"use client";

// The footer's markup. A client component only to keep pages small: Next.js
// writes the layout into every page's payloads, so the footer's elements go in
// one shared script instead and each page carries just the two props. The text
// is still in the HTML.

import { FEED_PATH, FOOTER_DISCLAIMER } from "@/lib/site";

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
          <a href="https://www.haidartechsolutions.com" target="_blank" rel="noopener noreferrer" className="hover:text-fg hover:underline">
            Built by Haidar Tech Solutions
          </a>
        </p>
        <p>
          <a href={FEED_PATH} className="hover:text-fg hover:underline">
            RSS feed
          </a>
        </p>
        <p>© {generatedAt.slice(0, 4)} FPL Stats</p>
      </div>
    </footer>
  );
}
