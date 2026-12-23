/**
 * Keeps the keyboard's place when a button goes away with its own press: "Add"
 * turns into "In your squad", a benched player moves to another list, a
 * removed one leaves. The browser would drop focus to the top of the page, so
 * it moves to the same player's link in that section, or else to the section's
 * heading. Put it on the tool's outermost element as `onClick`.
 */
export function keepFocus(event: React.MouseEvent<HTMLElement>) {
  const root = event.currentTarget;
  const button = event.target instanceof Element ? event.target.closest("button") : null;
  if (!button) return;
  const section = button.closest("section") ?? root;
  const player = button.closest("li, th")?.querySelector("a")?.getAttribute("href");

  requestAnimationFrame(() => {
    const active = document.activeElement;
    const lost = !active || active === document.body || (active instanceof HTMLButtonElement && active.disabled);
    if (!lost) return;
    const link = player ? section.querySelector<HTMLElement>(`a[href="${CSS.escape(player)}"]`) : null;
    const heading = (section.isConnected ? section : root).querySelector<HTMLElement>("h2");
    if (!link && heading) heading.tabIndex = -1;
    (link ?? heading)?.focus({ preventScroll: link !== null });
  });
}

/** Smooth scrolling, unless the visitor asked their system for less motion. */
export const scrollBehavior = (): ScrollBehavior =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
