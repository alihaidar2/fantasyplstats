"use client";

import * as React from "react";
import type { NavSection } from "@/lib/nav";
import { PATHS } from "@/lib/site";
import type { SearchDialogProps } from "./search-dialog";

// The search button in the top bar, on every page, so it holds as little as it
// can: the search box, its styles and the matching (search-dialog.tsx) are
// fetched when it is first pointed at or opened, and the names after that.
//
// In the HTML it is a link to the players table, which has a search of its
// own: that is what it does without JavaScript, before the page is ready and
// if the search can't be fetched. Script turns it into a button. "/" and
// Ctrl+K or Cmd+K open it too, unless the visitor is typing or in a dialog.

const load = () => import("./search-dialog");
/** Fetches the code ahead of the click; if that fails, the click tries again. */
const preload = () => void load().catch(() => {});

const TYPING = "input:not([type=checkbox],[type=radio],[type=range]),textarea,select,[contenteditable],[role=listbox]";

export function SearchButton({ sections, ref }: Readonly<{ sections: NavSection[]; ref: React.RefObject<HTMLAnchorElement | null> }>) {
  const [dialog, setDialog] = React.useState<(Omit<SearchDialogProps, "sections" | "onClose"> & { View: React.ComponentType<SearchDialogProps> }) | null>(null);
  const opening = React.useRef(false);

  const open = React.useCallback(() => {
    if (opening.current) return;
    opening.current = true;
    const opener = document.activeElement;
    // Until the box is there, a stand-in takes the focus and the first letters.
    // Phones only open their keyboard for a focus made during the tap itself.
    const standIn = document.createElement("input");
    standIn.setAttribute("aria-label", "Search");
    standIn.style.cssText = "position:fixed;top:0;opacity:0;font-size:16px";
    document.body.append(standIn);
    standIn.focus();
    load().then(
      ({ SearchDialog }) => setDialog({ View: SearchDialog, standIn, opener }),
      () => window.location.assign(PATHS.players),
    );
  }, []);

  React.useEffect(() => {
    const button = ref.current;
    for (const [name, value] of [
      ["role", "button"],
      ["aria-haspopup", "dialog"],
      ["aria-keyshortcuts", "/ Control+K Meta+K"],
    ]) {
      button?.setAttribute(name, value);
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const command = event.ctrlKey || event.metaKey;
      if (event.defaultPrevented || event.altKey || (command ? event.shiftKey || event.key.toLowerCase() !== "k" : event.key !== "/")) return;
      if ((event.target as Element).closest?.(TYPING) || document.querySelector("dialog[open],[role=dialog]")) return;
      event.preventDefault();
      open();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, ref]);

  return (
    <>
      <a
        ref={ref}
        href={PATHS.players}
        className="icon-btn search"
        aria-label="Search"
        title="Search (press /)"
        onPointerEnter={preload}
        onClick={(event) => {
          // A new tab, as for any link.
          if (event.ctrlKey || event.metaKey || event.shiftKey) return;
          event.preventDefault();
          open();
        }}
        onKeyDown={(event) => {
          if (event.key !== " ") return;
          event.preventDefault();
          open();
        }}
      />
      {dialog && (
        <dialog.View
          standIn={dialog.standIn}
          opener={dialog.opener}
          sections={sections}
          onClose={() => {
            opening.current = false;
            setDialog(null);
          }}
        />
      )}
    </>
  );
}
