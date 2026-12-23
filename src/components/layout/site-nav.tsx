"use client";

import * as React from "react";
import { clsx } from "clsx";
import { usePathname, useSelectedLayoutSegment } from "next/navigation";
import { Menu, X } from "lucide-react";
import { IntentLink } from "@/components/common/intent-link";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { activeTab, buildNav, currentTopLink, navState, normalisePath, TAB_BAR, TOP_LINKS, type NavGameweeks, type NavSection } from "@/lib/nav";
import { PATHS, SITE_NAME } from "@/lib/site";

// The site's navigation, on every page.
//
// From `md` up: a sidebar with the logo, the overview and briefing links and a group of
// links per section (src/lib/nav.ts), and the theme toggle at the bottom.
//
// Below `md`: a top bar (logo, next deadline linking to its briefing, Menu button) and a bottom tab
// bar (Home, Fixtures, Players, Live, More). Menu and More open the same
// panel with every section's links (the disclosure pattern: ordinary links,
// with aria-expanded on the buttons). Escape closes it and puts focus back on
// the button that opened it; clicking outside it, moving focus out of it or
// following a link closes it too. Opening it from More moves focus into it. It is only in the DOM while open, so it
// adds nothing to each page's HTML.
//
// The current page's link gets aria-current="page". A page with no link of
// its own (a player, a match) highlights its section's main link instead.
// The links fetch their page on intent, not on sight (intent-link.tsx).
// Styles are the nav-* and tab classes in globals.css, joined with clsx rather
// than cn: nothing here overrides a class, and cn would put tailwind-merge
// (about 8 KB gzipped) on every page.

export interface NavDeadline {
  gameweek: number;
  /** ISO timestamp. */
  time: string;
  /** "Sat 19 Dec, 11:00 UK time" */
  label: string;
  /** "Sat 11:00" */
  short: string;
}

function useNav(gameweeks: NavGameweeks) {
  const pathname = usePathname() ?? "/";
  const segment = useSelectedLayoutSegment();
  const sections = React.useMemo(() => buildNav(gameweeks), [gameweeks]);
  const tab = activeTab(pathname, segment);
  return { sections, ...navState(sections, pathname, segment), top: currentTopLink(pathname, segment), tab, path: normalisePath(pathname) };
}

function Logo({ small = false }: { small?: boolean }) {
  return (
    <IntentLink href={PATHS.home} className={clsx("flex items-center gap-2.5 font-bold text-fg", small ? "text-base" : "px-2 text-[17px]")}>
      <span
        aria-hidden
        className={clsx(
          "inline-flex items-center justify-center rounded-md border-[1.5px] border-brand font-mono text-brand",
          small ? "size-6 text-[10px]" : "size-[26px] text-[11px]",
        )}
      >
        fs
      </span>
      {SITE_NAME}
    </IntentLink>
  );
}

function Groups({
  sections,
  active,
  current,
  top,
  idPrefix,
  onNavigate,
  className,
}: Readonly<{
  sections: NavSection[];
  active: string | null;
  current: string | null;
  /** The current page, when it is one of the links above the sections. */
  top: string | null;
  idPrefix: string;
  onNavigate?: () => void;
  className?: string;
}>) {
  return (
    <div className={className}>
      <ul className="nav-list">
        {TOP_LINKS.map((link) => (
          <li key={link.href}>
            <IntentLink href={link.href} aria-current={link.href === top ? "page" : undefined} onClick={onNavigate}>
              {link.label}
            </IntentLink>
          </li>
        ))}
      </ul>
      {sections.map((section) => {
        const isActive = section.id === active;
        return (
          <div key={section.id}>
            <p id={`${idPrefix}-${section.id}`} className="nav-group">
              {section.label}
              {isActive && <span className="sr-only"> (current section)</span>}
            </p>
            <ul aria-labelledby={`${idPrefix}-${section.id}`} className="nav-list">
              {section.links.map((link) => (
                <li key={link.href}>
                  <IntentLink
                    href={link.href}
                    aria-current={link.href === current ? "page" : undefined}
                    data-active={(isActive && current === null && link.href === section.href) || undefined}
                    onClick={onNavigate}
                  >
                    {link.label}
                  </IntentLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function Sidebar({ gameweeks }: Readonly<{ gameweeks: NavGameweeks }>) {
  const { sections, active, current, top } = useNav(gameweeks);
  return (
    <header className="sticky top-0 hidden h-dvh w-[220px] shrink-0 flex-col gap-4 overflow-y-auto border-r border-line px-3.5 py-5 md:flex">
      <Logo />
      <nav aria-label="Main">
        <Groups sections={sections} active={active} current={current} top={top} idPrefix="nav" className="flex flex-col gap-3" />
      </nav>
      <ThemeToggle className="mt-auto" />
    </header>
  );
}

function PhoneNav({ gameweeks, deadline }: Readonly<{ gameweeks: NavGameweeks; deadline: NavDeadline | null }>) {
  const { sections, active, current, top, tab, path } = useNav(gameweeks);
  const [open, setOpen] = React.useState(false);
  const menuButton = React.useRef<HTMLButtonElement>(null);
  const moreButton = React.useRef<HTMLButtonElement>(null);
  const opener = React.useRef<HTMLButtonElement | null>(null);
  const panel = React.useRef<HTMLElement>(null);
  const id = "mnav";

  const toggle = (button: HTMLButtonElement | null) => {
    opener.current = button;
    setOpen((o) => !o);
  };

  React.useEffect(() => {
    if (!open) return;
    // The panel comes before the tab bar in the page, so from More the next Tab
    // would leave it (and close it): start inside it instead.
    if (opener.current === moreButton.current) panel.current?.focus();
    const inside = (target: EventTarget | null) =>
      target instanceof Node &&
      [panel.current, menuButton.current, moreButton.current].some((el) => el?.contains(target));
    const onPointerDown = (event: PointerEvent) => {
      if (!inside(event.target)) setOpen(false);
    };
    const onFocusIn = (event: FocusEvent) => {
      if (!inside(event.target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        opener.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("keydown", onKeyDown);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-line bg-canvas md:hidden">
        <div className="flex items-center gap-2.5 px-4 py-2.5">
          <Logo small />
          {deadline && (
            <IntentLink href={PATHS.briefing} onClick={close} className="ml-auto py-2.5 font-mono text-[11px] font-bold text-gold hover:underline">
              <span className="sr-only">Deadline briefing, next deadline: </span>
              <time dateTime={deadline.time} title={`Gameweek ${deadline.gameweek} deadline: ${deadline.label}`}>
                GW{deadline.gameweek} · {deadline.short}
              </time>
            </IntentLink>
          )}
          <button
            ref={menuButton}
            type="button"
            aria-label="Menu"
            aria-expanded={open}
            aria-controls={`${id}-menu`}
            onClick={() => toggle(menuButton.current)}
            className={clsx("icon-btn", !deadline && "ml-auto")}
          >
            {open ? <X className="size-[18px]" aria-hidden /> : <Menu className="size-[18px]" aria-hidden />}
          </button>
        </div>
        {open && (
          <nav
            ref={panel}
            id={`${id}-menu`}
            aria-label="Main"
            tabIndex={-1}
            className="absolute inset-x-0 top-full h-[calc(100dvh-65px)] overflow-y-auto bg-canvas px-4 pt-3 pb-28"
          >
            <Groups
              sections={sections}
              active={active}
              current={current}
              top={top}
              idPrefix={id}
              onNavigate={close}
              className="nav-list-lg mx-auto grid max-w-2xl gap-x-6 gap-y-4 sm:grid-cols-2"
            />
            <ThemeToggle large className="mx-auto mt-6 max-w-2xl" />
          </nav>
        )}
      </header>

      <nav
        aria-label="Shortcuts"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-panel px-1 pt-1.5 pb-[max(env(safe-area-inset-bottom),0.75rem)] md:hidden"
      >
        {TAB_BAR.map((t) => (
          <IntentLink
            key={t.id}
            href={t.href}
            className="tab"
            aria-current={tab !== null && path === t.href ? "page" : undefined}
            data-active={(!open && tab === t.id) || undefined}
            onClick={close}
          >
            {t.label}
          </IntentLink>
        ))}
        <button
          ref={moreButton}
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-menu`}
          onClick={() => toggle(moreButton.current)}
          className="tab"
          data-active={open || tab === "more" || undefined}
        >
          More
        </button>
      </nav>
    </>
  );
}

export default function SiteNav({
  gameweeks,
  deadline,
}: Readonly<{ gameweeks: NavGameweeks; deadline: NavDeadline | null }>) {
  return (
    <>
      <Sidebar gameweeks={gameweeks} />
      <PhoneNav gameweeks={gameweeks} deadline={deadline} />
    </>
  );
}
