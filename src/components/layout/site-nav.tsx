"use client";

import * as React from "react";
import { usePathname, useSelectedLayoutSegment } from "next/navigation";
import { IntentLink } from "@/components/common/intent-link";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { SearchButton } from "@/components/layout/search-button";
import { activeTab, buildNav, currentTopLink, navState, normalisePath, TAB_BAR, TOP_LINKS, type NavGameweeks, type NavSection } from "@/lib/nav";
import { PATHS, SITE_NAME } from "@/lib/site";

// The site's navigation, on every page: one header bar on the grass.
//
// From the `nav` breakpoint (1240 px) up: the logo, Home, one item per section
// (src/lib/nav.ts), the next deadline (a link to its briefing) and the theme
// button. A section with several pages is a <details> menu, so its links are
// in the HTML and open without JavaScript; the browser keeps one open at a
// time (they share a name). Script adds what <details> lacks: Escape closes a
// menu and puts focus back on its summary, and clicking or tabbing out of it,
// or following a link, closes it.
//
// Below that: the logo, the deadline and a Menu button, and a floating tab
// bar (Home, Fixtures, Players, Live, More). Menu and More open the same
// panel with every section's links and the theme choice (the disclosure
// pattern: ordinary links, with aria-expanded on the buttons), under a button
// for the site-wide search (search-button.tsx), which the bar has too. Escape closes
// it and puts focus back on the button that opened it; clicking outside it,
// moving focus out of it or following a link closes it too. Opening it from
// More moves focus into it. It is only in the DOM while open, so it adds
// nothing to each page's HTML.
//
// The current page's link gets aria-current="page". A page with no link of
// its own (a player, a match) highlights its section's item instead.
// The links fetch their page on intent, not on sight (intent-link.tsx).
// Styles are the topbar, nav-*, tab and icon-btn classes in globals.css (the
// icons are CSS masks there, so no page carries their SVG), joined with clsx
// rather than cn: nothing here overrides a class, and cn would put
// tailwind-merge (about 8 KB gzipped) on every page.

/** A step back, or the home page when there is nothing to go back to: a page opened straight from a link. */
function goBack() {
  const { navigation } = window as { navigation?: { canGoBack: boolean } };
  if (navigation ? navigation.canGoBack : window.history.length > 1) window.history.back();
  else window.location.assign(PATHS.home);
}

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

function Logo({ onClick }: { onClick?: () => void }) {
  return (
    <IntentLink href={PATHS.home} className="logo" onClick={onClick}>
      {SITE_NAME}
    </IntentLink>
  );
}

/** The phone menu's lists: the top links, then a labelled list per section. */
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

/** The desktop menu's items: Home, then a link or a <details> menu per section. */
function DesktopMenu({
  sections,
  active,
  current,
  top,
  onNavigate,
}: Readonly<{ sections: NavSection[]; active: string | null; current: string | null; top: string | null; onNavigate: () => void }>) {
  return (
    <nav aria-label="Main" className="nav-d">
      <IntentLink href={PATHS.home} className="nav-item" aria-current={top === PATHS.home ? "page" : undefined} onClick={onNavigate}>
        Home
      </IntentLink>
      {sections.map((section) => {
        const isActive = section.id === active;
        if (section.links.length === 1) {
          const isCurrent = section.href === current;
          return (
            <IntentLink
              key={section.id}
              href={section.href}
              className="nav-item"
              aria-current={isCurrent ? "page" : undefined}
              data-active={(isActive && !isCurrent) || undefined}
              onClick={onNavigate}
            >
              {section.label}
            </IntentLink>
          );
        }
        return (
          <details key={section.id} name="nav">
            <summary className="nav-item" data-active={isActive || undefined}>
              {section.label}
              {isActive && <span className="sr-only"> (current section)</span>}
            </summary>
            <ul>
              {section.links.map((link) => (
                <li key={link.href}>
                  <IntentLink href={link.href} aria-current={link.href === current ? "page" : undefined} onClick={onNavigate}>
                    {link.label}
                  </IntentLink>
                </li>
              ))}
            </ul>
          </details>
        );
      })}
    </nav>
  );
}

export default function SiteNav({
  gameweeks,
  deadline,
}: Readonly<{ gameweeks: NavGameweeks; deadline: NavDeadline | null }>) {
  const { sections, active, current, top, tab, path } = useNav(gameweeks);
  /** Which panel is open: the phone menu or the desktop theme choice. */
  const [open, setOpen] = React.useState<"menu" | "theme" | null>(null);
  const bar = React.useRef<HTMLElement>(null);
  const menuButton = React.useRef<HTMLButtonElement>(null);
  const moreButton = React.useRef<HTMLButtonElement>(null);
  const themeButton = React.useRef<HTMLButtonElement>(null);
  const search = React.useRef<HTMLAnchorElement>(null);
  const opener = React.useRef<HTMLButtonElement | null>(null);
  const panel = React.useRef<HTMLElement>(null);
  const themePanel = React.useRef<HTMLDivElement>(null);
  const id = "mnav";
  const menuOpen = open === "menu";

  const toggle = (which: "menu" | "theme", button: HTMLButtonElement | null) => {
    opener.current = button;
    setOpen((o) => (o === which ? null : which));
  };

  /** Closes the <details> menus, except one that holds `keep`. */
  const closeMenus = (keep?: EventTarget | null) => {
    for (const menu of bar.current?.querySelectorAll<HTMLDetailsElement>("details[open]") ?? []) {
      if (!(keep instanceof Node && menu.contains(keep))) menu.open = false;
    }
  };

  // The desktop <details> menus: close on Escape (focus back on the summary), and on a click or focus outside.
  React.useEffect(() => {
    const onOutside = (event: Event) => closeMenus(event.target);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      for (const menu of bar.current?.querySelectorAll<HTMLDetailsElement>("details[open]") ?? []) {
        const focused = menu.contains(document.activeElement);
        menu.open = false;
        if (focused) menu.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("focusin", onOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("focusin", onOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  // The phone menu and the theme choice.
  React.useEffect(() => {
    if (!open) return;
    // The menu comes before the tab bar in the page, so from More the next Tab
    // would leave it (and close it): start inside it instead.
    if (opener.current === moreButton.current) panel.current?.focus();
    const inside = (target: EventTarget | null) =>
      target instanceof Node &&
      [panel.current, themePanel.current, menuButton.current, moreButton.current, themeButton.current].some((el) => el?.contains(target));
    const onOutside = (event: Event) => {
      if (!inside(event.target)) setOpen(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(null);
        opener.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("focusin", onOutside);
    document.addEventListener("keydown", onKeyDown);
    // The phone menu covers the page: don't let the page scroll behind it.
    const overflow = document.body.style.overflow;
    if (open === "menu") document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("focusin", onOutside);
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  const close = () => {
    setOpen(null);
    closeMenus();
  };

  return (
    <>
      <header ref={bar} className="topbar">
        <div>
          {/* Shown only when the site is installed (globals.css): it has no browser bar then. Home is where it opens. */}
          {path !== PATHS.home && <button type="button" aria-label="Back" onClick={goBack} className="icon-btn back" />}
          <Logo onClick={close} />
          <DesktopMenu sections={sections} active={active} current={current} top={top} onNavigate={close} />
          <span className="max-nav:hidden flex-1" />
          <IntentLink href={PATHS.briefing} onClick={close} className="deadline" aria-current={top === PATHS.briefing ? "page" : undefined}>
            {deadline ? (
              <>
                <span className="sr-only">Deadline briefing, next deadline: </span>
                <time dateTime={deadline.time} title={`Gameweek ${deadline.gameweek} deadline: ${deadline.label}`}>
                  GW{deadline.gameweek} {deadline.short}
                  <span className="uk"> UK</span>
                  <span className="sr-only"> time</span>
                </time>
              </>
            ) : (
              "Briefing"
            )}
          </IntentLink>
          <SearchButton ref={search} sections={sections} />
          <div className="max-nav:hidden relative">
            <button
              ref={themeButton}
              type="button"
              aria-label="Colour theme"
              aria-expanded={open === "theme"}
              aria-controls="theme-menu"
              onClick={() => toggle("theme", themeButton.current)}
              className="icon-btn"
            />
            {open === "theme" && (
              <div ref={themePanel} id="theme-menu" className="popover">
                <ThemeToggle />
              </div>
            )}
          </div>
          <button
            ref={menuButton}
            type="button"
            aria-label="Menu"
            aria-expanded={menuOpen}
            aria-controls={`${id}-menu`}
            onClick={() => toggle("menu", menuButton.current)}
            className="icon-btn menu nav:hidden"
          />
        </div>
        {menuOpen && (
          <nav ref={panel} id={`${id}-menu`} aria-label="Main" tabIndex={-1} className="nav-panel">
            <button type="button" className="menu-search" onClick={() => search.current?.click()}>
              Search players, clubs and pages
            </button>
            <Groups
              sections={sections}
              active={active}
              current={current}
              top={top}
              idPrefix={id}
              onNavigate={close}
              className="mx-auto grid max-w-2xl gap-x-6 gap-y-2 sm:grid-cols-2"
            />
            <ThemeToggle className="mx-auto mt-6 max-w-2xl" />
            {/* Installed, there is no reload button, and a phone can bring back a page from hours ago. */}
            <button type="button" className="btn mx-auto mt-6 hidden w-full max-w-2xl installed:flex" onClick={() => window.location.reload()}>
              Reload this page
            </button>
          </nav>
        )}
      </header>

      <nav aria-label="Shortcuts" className="tabs">
        {TAB_BAR.map((t) => (
          <IntentLink
            key={t.id}
            href={t.href}
            className="tab"
            aria-current={tab !== null && path === t.href ? "page" : undefined}
            data-active={(!menuOpen && tab === t.id) || undefined}
            onClick={close}
          >
            {t.label}
          </IntentLink>
        ))}
        <button
          ref={moreButton}
          type="button"
          aria-expanded={menuOpen}
          aria-controls={`${id}-menu`}
          onClick={() => toggle("menu", moreButton.current)}
          className="tab"
          data-active={menuOpen || tab === "more" || undefined}
        >
          More
        </button>
      </nav>
    </>
  );
}
