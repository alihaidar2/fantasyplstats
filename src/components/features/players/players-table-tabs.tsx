"use client";

import * as React from "react";

import type { PlayersTableView, PlayersTableViewId } from "./players-table-views";

export const tabIdFor = (view: PlayersTableViewId) => `players-view-tab-${view}`;

/**
 * Accessible tabs (WAI-ARIA tabs pattern, automatic activation): only the
 * selected tab is in the tab order, and the arrow keys, Home and End move
 * between tabs and select them. They are the shared `seg` track: the chosen
 * tab is raised by its aria-selected.
 */
export function PlayersTableTabs({
  views,
  selected,
  onSelect,
  panelId,
}: Readonly<{
  views: readonly PlayersTableView[];
  selected: PlayersTableViewId;
  onSelect: (view: PlayersTableViewId) => void;
  panelId: string;
}>) {
  const tabs = React.useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = views.length;
    const targets: Record<string, number> = {
      ArrowRight: (index + 1) % count,
      ArrowLeft: (index - 1 + count) % count,
      Home: 0,
      End: count - 1,
    };
    const next = targets[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onSelect(views[next].id);
    tabs.current[next]?.focus();
  }

  return (
    <div role="tablist" aria-label="Player stats" className="seg">
      {views.map((view, index) => {
        const active = view.id === selected;
        return (
          <button
            key={view.id}
            ref={(el) => {
              tabs.current[index] = el;
            }}
            id={tabIdFor(view.id)}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={panelId}
            tabIndex={active ? 0 : -1}
            onClick={() => onSelect(view.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {view.label}
          </button>
        );
      })}
    </div>
  );
}
