"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { POS_CLASS } from "@/components/common/pos";
import { Shirt } from "@/components/common/shirt";
import { FOOTER_LINKS, TOP_LINKS, type NavSection } from "@/lib/nav";
import {
  addRecent,
  decodeRecent,
  detailFor,
  encodeRecent,
  GROUP_LABELS,
  indexEntries,
  mostOwned,
  pageEntries,
  search,
  SEARCH_INDEX_PATH,
  suggestedPages,
  type SearchEntry,
  type SearchIndex,
} from "@/lib/search";
import { PATHS } from "@/lib/site";
import styles from "./search.module.css";

// The site-wide search: a modal dialog with a combobox (WAI-ARIA's "list
// autocomplete with automatic selection"). Focus stays in the field; the arrow
// keys move through the results, Enter opens the marked one and Escape closes.
// The results are ordinary links, so Ctrl+click opens a new tab. Loaded only
// when it is opened (search-button.tsx).

/** This browser's last picks, by `code` and with their season (search.ts). They are sent nowhere. */
const RECENT_KEY = "fplstats-recent-searches";

const POSITIONS = ["", "GKP", "DEF", "MID", "FWD"];

const readRecent = (season: string) => {
  try {
    return decodeRecent(window.localStorage.getItem(RECENT_KEY), season);
  } catch {
    return [];
  }
};

/** Without storage (a private window, or full) the picks just aren't kept. */
const saveRecent = (keys: readonly string[], season: string) => {
  try {
    if (keys.length === 0) window.localStorage.removeItem(RECENT_KEY);
    else window.localStorage.setItem(RECENT_KEY, encodeRecent(keys, season));
  } catch {}
};

interface Loaded {
  season: string;
  entries: SearchEntry[];
}

/** Fetched once per visit, and again after a failure. */
let request: Promise<Loaded> | null = null;
let loaded: Loaded | null = null;

const loadIndex = () =>
  (request ??= fetch(SEARCH_INDEX_PATH)
    .then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const index = (await response.json()) as SearchIndex;
      return (loaded = { season: index.season, entries: indexEntries(index) });
    })
    .catch((error) => {
      request = null;
      throw error;
    }));

export interface SearchDialogProps {
  sections: readonly NavSection[];
  /** The field that held the focus, and whatever was typed, until this was ready. */
  standIn: HTMLInputElement;
  /** What had the focus before. */
  opener: Element | null;
  onClose: () => void;
}

interface Shown {
  id: string;
  label: string;
  entries: SearchEntry[];
}

function Picture({ entry }: Readonly<{ entry: SearchEntry }>) {
  if (entry.club) {
    return (
      <span className="shirt-tile shirt-tile-sm">
        <Shirt club={entry.club} />
      </span>
    );
  }
  return <span className={styles.icon} data-group={entry.group} aria-hidden />;
}

export function SearchDialog({ sections, standIn, opener, onClose }: Readonly<SearchDialogProps>) {
  const [query, setQuery] = React.useState(standIn.value);
  const [index, setIndex] = React.useState(loaded);
  const [failed, setFailed] = React.useState(false);
  /**
   * The marked result, by group and entry, so it stays on the same one when the
   * names load above it; null leaves it to the query: the best one, or none before typing.
   */
  const [marked, setMarked] = React.useState<string | null>(null);
  const [recent, setRecent] = React.useState(() => (loaded ? readRecent(loaded.season) : []));
  const dialog = React.useRef<HTMLDialogElement>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const list = React.useRef<HTMLDivElement>(null);
  /** Set when a result was opened: the focus then belongs in the new page. */
  const opened = React.useRef(false);

  const fetchIndex = React.useCallback(() => {
    loadIndex().then(
      (data) => {
        setIndex(data);
        setRecent(readRecent(data.season));
      },
      () => setFailed(true),
    );
  }, []);

  React.useEffect(() => {
    if (!loaded) fetchIndex();
  }, [fetchIndex]);

  // Opens over the page, which stops scrolling behind it without moving: where
  // the scrollbar takes room, its room is kept.
  React.useLayoutEffect(() => {
    const box = dialog.current!;
    const root = document.documentElement;
    const { overflow, scrollbarGutter } = root.style;
    if (window.innerWidth > root.clientWidth) root.style.scrollbarGutter = "stable";
    root.style.overflow = "hidden";
    box.showModal();
    input.current!.focus();
    input.current!.setSelectionRange(standIn.value.length, standIn.value.length);
    standIn.remove();

    // A phone's keyboard covers the page instead of shrinking it: fit the sheet to what is left.
    const view = window.visualViewport;
    const fit = () => {
      if (!view || view.scale > 1.01) return;
      box.style.setProperty("--sheet-height", `${view.height}px`);
      box.style.setProperty("--sheet-top", `${view.offsetTop}px`);
    };
    fit();
    view?.addEventListener("resize", fit);
    view?.addEventListener("scroll", fit);
    return () => {
      view?.removeEventListener("resize", fit);
      view?.removeEventListener("scroll", fit);
      root.style.overflow = overflow;
      root.style.scrollbarGutter = scrollbarGutter;
      // Until it is closed, nothing behind it can take the focus.
      box.close();
      // Back where the visitor was, or into the page they chose. The phone
      // menu closes behind the search, so its button may be gone.
      const back = opened.current
        ? document.getElementById("main")
        : opener instanceof HTMLElement && opener.isConnected && opener !== document.body
          ? opener
          : document.querySelector<HTMLElement>("a.search");
      back?.focus({ preventScroll: true });
    };
  }, [standIn, opener]);

  const pages = React.useMemo(() => pageEntries(sections, [...TOP_LINKS, ...FOOTER_LINKS]), [sections]);
  const entries = React.useMemo(() => [...pages, ...(index?.entries ?? [])], [pages, index]);
  const typed = query.trim() !== "";
  const hits = React.useMemo(() => search(entries, query), [entries, query]);

  const groups: Shown[] = typed
    ? hits.groups.map((g) => ({ id: g.group, label: GROUP_LABELS[g.group], entries: g.entries }))
    : [
        { id: "recent", label: "Recent", entries: recent.flatMap((key) => entries.find((e) => e.key === key) ?? []) },
        { id: "owned", label: "Most owned players", entries: mostOwned(entries) },
        { id: "pages", label: "Pages and tools", entries: suggestedPages(entries) },
      ].filter((g) => g.entries.length > 0);
  const options = groups.flatMap((g) => g.entries);
  const ids = groups.flatMap((g) => g.entries.map((e) => `${g.id}:${e.key}`));
  const markedAt = marked === null ? -1 : ids.indexOf(marked);
  const at = markedAt >= 0 ? markedAt : typed && options.length > 0 ? 0 : null;

  const players = hits.groups.find((g) => g.group === "players");
  const nothing = typed && options.length === 0;
  const status = failed
    ? "The players and clubs didn't load, so only pages are listed."
    : !index
      ? "Loading players and clubs…"
      : !typed
        ? ""
        : nothing
          ? `No results for “${query.trim()}”`
          : hits.close
            ? "Nothing is spelt quite like that. These are the closest."
            : players && players.total > players.entries.length
              ? `Showing ${players.entries.length} of ${players.total} players. Keep typing to narrow it down.`
              : `${options.length} ${options.length === 1 ? "result" : "results"}`;

  const mark = (next: number) => {
    setMarked(ids[next]);
    list.current?.querySelectorAll('[role="option"]')[next]?.scrollIntoView({ block: "nearest" });
  };

  const type = (text: string) => {
    setQuery(text);
    setMarked(null);
    list.current?.scrollTo(0, 0);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    // Enter and the arrows belong to the keyboard while it is composing a character.
    if (event.nativeEvent.isComposing) return;
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && options.length > 0) {
      event.preventDefault();
      const down = event.key === "ArrowDown";
      mark(at === null ? (down ? 0 : options.length - 1) : (at + (down ? 1 : -1) + options.length) % options.length);
    } else if (event.key === "Enter" && at !== null) {
      event.preventDefault();
      // As a click, with the keys held: Ctrl+Enter opens a new tab.
      const { ctrlKey, metaKey, shiftKey } = event;
      list.current?.querySelectorAll('[role="option"]')[at]?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey, metaKey, shiftKey }));
    } else if (event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      input.current?.select();
    }
  };

  const onPick = (event: React.MouseEvent, entry: SearchEntry) => {
    if (index) {
      const next = addRecent(readRecent(index.season), entry.key);
      saveRecent(next, index.season);
      setRecent(next);
    }
    // A new tab or window: the search stays for the next one.
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    opened.current = true;
    onClose();
  };

  let n = -1;
  return createPortal(
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-label="Search the site"
      // Escape. (Also sent when the clean-up above closes it.)
      onClose={(event) => !event.currentTarget.open && onClose()}
      // The box fills the dialog, so a click on the dialog itself is one on the shade around it.
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className={styles.box}>
        <div className={styles.top}>
          <input
            ref={input}
            className={`field ${styles.input}`}
            type="text"
            inputMode="search"
            enterKeyHint="go"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Player, club or page"
            role="combobox"
            aria-label="Search for a player, club or page"
            aria-autocomplete="list"
            aria-expanded={options.length > 0}
            aria-controls="search-results"
            aria-activedescendant={at === null ? undefined : `search-${at}`}
            value={query}
            onChange={(event) => type(event.target.value)}
            onKeyDown={onKeyDown}
          />
          {query !== "" && (
            <button
              type="button"
              className={styles.clear}
              aria-label="Clear the search"
              onClick={() => {
                type("");
                input.current?.focus();
              }}
            />
          )}
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
        <div ref={list} className={styles.results}>
          <div id="search-results" role="listbox" aria-label="Results">
            {groups.map((group) => (
              <div key={group.id} role="group" aria-labelledby={`search-in-${group.id}`}>
                <p id={`search-in-${group.id}`} role="presentation" className={styles.heading}>
                  {group.label}
                </p>
                {group.entries.map((entry) => {
                  const i = ++n;
                  return (
                    <Link
                      key={entry.key}
                      id={`search-${i}`}
                      role="option"
                      aria-selected={i === at}
                      tabIndex={-1}
                      href={entry.path}
                      prefetch={false}
                      className={`${styles.option} ${POS_CLASS[entry.pos ?? 0]}`}
                      // Keep the focus, and a phone's keyboard, where they are.
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseMove={() => i !== at && setMarked(ids[i])}
                      onClick={(event) => onPick(event, entry)}
                    >
                      <Picture entry={entry} />
                      <span className={styles.name}>
                        <b>{entry.label}</b>
                        <small>{detailFor(entry, query)}</small>
                      </span>
                      {entry.pos && <span className="pos">{POSITIONS[entry.pos]}</span>}
                    </Link>
                  );
                })}
              </div>
            ))}
          </div>
          {nothing && index && (
            <div className={styles.nothing}>
              <b>No results for “{query.trim()}”</b>
              <p>Check the spelling, or try a surname, a club or the name of a page.</p>
            </div>
          )}
          <div className={styles.foot}>
            <p role="status" className={nothing && index ? "sr-only" : undefined}>
              {status}
            </p>
            {failed && (
              <button type="button" className="btn" onClick={() => {
                  setFailed(false);
                  fetchIndex();
                }}
              >
                Try again
              </button>
            )}
            {(nothing || failed) && (
              <Link
                href={PATHS.players}
                prefetch={false}
                className="btn"
                onClick={() => {
                  opened.current = true;
                  onClose();
                }}
              >
                Browse all players
              </Link>
            )}
            {!typed && groups[0]?.id === "recent" && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  saveRecent([], "");
                  setRecent([]);
                  setMarked(null);
                  input.current?.focus();
                }}
              >
                Clear recent
              </button>
            )}
          </div>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
