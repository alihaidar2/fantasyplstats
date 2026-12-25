/**
 * Keeps the keyboard's place when a button goes away with its own press: "Add"
 * turns into "In your squad", a benched player moves to another list, a
 * removed one leaves. The browser would drop focus to the top of the page, so
 * it moves to the same player's link in that section, or else to the section's
 * heading (or, with no heading, to its element marked `data-focus-fallback`). Put it on the tool's outermost element as `onClick`.
 */
export function keepFocus(event: React.MouseEvent<HTMLElement>) {
  const root = event.currentTarget;
  const button = event.target instanceof Element ? event.target.closest("button") : null;
  if (!button) return;
  const section = button.closest("section") ?? root;
  const player = button.closest("li, th")?.querySelector("a")?.getAttribute("href");

  requestAnimationFrame(() => {
    // A button that is still there has lost nothing. Safari gives a clicked or tapped button no focus, so there the
    // page's body has it after every press, and moving it to the heading would scroll the page away from the button.
    if (button.isConnected && !button.disabled && button.getClientRects().length > 0) return;
    const active = document.activeElement;
    // In a sheet, the dialog takes the focus a removed button drops: that is as lost as the page's body.
    const lost =
      !active ||
      active === document.body ||
      (active instanceof HTMLButtonElement && active.disabled) ||
      active.getAttribute("role") === "dialog";
    if (!lost) return;
    const link = player ? section.querySelector<HTMLElement>(`a[href="${CSS.escape(player)}"]`) : null;
    const within = section.isConnected ? section : root;
    // A list with no heading of its own (in a sheet) has a line that says how many players it shows.
    const heading = within.querySelector<HTMLElement>("h2") ?? within.querySelector<HTMLElement>("[data-focus-fallback]");
    if (!link && heading) heading.tabIndex = -1;
    (link ?? heading)?.focus({ preventScroll: link !== null });
  });
}

/** Smooth scrolling, unless the visitor asked their system for less motion. */
export const scrollBehavior = (): ScrollBehavior =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
