// Class strings the feature pages share, so a card or a text link looks the
// same everywhere (and is changed in one place). The colours are the design
// tokens in globals.css, so both follow the light or dark theme.

/** A content card: every tool page's panels (the `panel` class in globals.css). */
export const CARD_CLASS = "panel";

/** An inline text link. */
export const LINK_CLASS = "font-medium text-brand hover:underline";

/** A link inside a sentence: underlined, since its colour alone is too close to the text around it (WCAG 1.4.1). */
export const PROSE_LINK_CLASS = "text-brand underline underline-offset-2 hover:decoration-2";

/** Styles every link inside the element it's on, so a list of links carries no classes of its own. */
export const INNER_LINKS_CLASS =
  "[&_a]:font-medium [&_a]:text-emerald-700 [&_a:hover]:underline dark:[&_a]:text-emerald-300";
