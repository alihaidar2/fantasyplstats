import { getSnapshot } from "@/lib/data";
import { formatUpdatedAt } from "@/lib/fpl";
import { FOOTER_DISCLAIMER } from "@/lib/site";

export default function Footer() {
  const { generatedAt } = getSnapshot();
  return (
    <footer className="mt-auto border-t border-line px-4 py-4 text-xs text-subtle md:px-6">
      <div className="flex flex-col items-center justify-between gap-1 sm:flex-row">
        <p>© 2024 FPL Stats</p>
        <p>
          Data from the FPL API · Data updated <time dateTime={generatedAt}>{formatUpdatedAt(generatedAt)}</time>
        </p>
      </div>
      <p className="mt-2 text-center">{FOOTER_DISCLAIMER}</p>
      <p className="mt-1 text-center">
        <a href="https://www.haidartechsolutions.com" target="_blank" rel="noopener noreferrer" className="text-[11px] hover:text-fg">
          Built by Haidar Tech Solutions
        </a>
      </p>
    </footer>
  );
}
