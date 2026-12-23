import { getSnapshot } from "@/lib/data";
import { formatUpdatedAt } from "@/lib/fpl";
import { FEED_PATH, FOOTER_DISCLAIMER } from "@/lib/site";

export default function Footer() {
  const { generatedAt } = getSnapshot();
  return (
    <footer className="mt-auto border-t border-line text-xs text-subtle">
      {/* The same box as the page container (.page in globals.css), so the footer lines up with the page. */}
      <div className="gutter flex max-w-[1600px] flex-col gap-1 py-4 text-center sm:text-left">
        <div className="flex flex-col gap-1 sm:flex-row sm:justify-between">
          <p>© 2024 FPL Stats</p>
          <p>
            Data from the FPL API · Data updated <time dateTime={generatedAt}>{formatUpdatedAt(generatedAt)}</time>
          </p>
        </div>
        <p>{FOOTER_DISCLAIMER}</p>
        <p>
          <a href="https://www.haidartechsolutions.com" target="_blank" rel="noopener noreferrer" className="text-[11px] hover:text-fg">
            Built by Haidar Tech Solutions
          </a>{" "}
          ·{" "}
          <a href={FEED_PATH} className="text-[11px] hover:text-fg">
            RSS feed
          </a>
        </p>
      </div>
    </footer>
  );
}
