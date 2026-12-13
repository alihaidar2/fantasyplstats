// The colour theme: the visitor's explicit choice, or "system" to follow the
// operating system. Plain module (no "use client"), so the server layout can
// inline THEME_SCRIPT.

export type Theme = "dark" | "light" | "system";

/** Where the theme choice is kept. */
export const THEME_STORAGE_KEY = "fpl-theme";

/**
 * Runs in <head> before the page paints and puts a stored explicit choice on
 * <html>, so the page doesn't flash the other theme. With "system" (or
 * nothing stored) <html> gets no class and the CSS follows the operating
 * system. Kept tiny: it is inlined into every page.
 */
export const THEME_SCRIPT = `try{var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(t==="light"||t==="dark")document.documentElement.classList.add(t)}catch(e){}`;
