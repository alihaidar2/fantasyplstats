"use client";

// On a phone the captaincy grid is a row per manager that opens. The rows and
// their "All gameweeks" buttons are server-rendered inside this wrapper, with
// every gameweek showing; once this runs, each row closes to its newest four
// and its button opens it (creators.css reads data-ready and aria-expanded).
// The wrapper takes the rendered table as children, so the grid's data is not
// sent a second time as props.

import * as React from "react";

export function RowToggle({ label, children }: Readonly<{ label: string; children: React.ReactNode }>) {
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const wrapper = ref.current;
    if (!wrapper) return;
    for (const button of wrapper.querySelectorAll("button[aria-expanded]")) button.setAttribute("aria-expanded", "false");
    // Set on the element, not through state: nothing here needs React to render again.
    wrapper.dataset.ready = "";
  }, []);

  return (
    <div
      ref={ref}
      className="cr-scroll cr-gridwrap"
      tabIndex={0}
      role="group"
      aria-label={label}
      onClick={(event) => {
        const button = (event.target as Element).closest("button[aria-expanded]");
        if (button) button.setAttribute("aria-expanded", button.getAttribute("aria-expanded") === "true" ? "false" : "true");
      }}
    >
      {children}
    </div>
  );
}
