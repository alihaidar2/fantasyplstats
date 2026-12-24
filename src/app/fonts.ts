import localFont from "next/font/local";

// Geist, the Matchday design's one typeface, for text, headings and figures
// (tabular figures are switched on in globals.css). Self-hosted from two
// subsets of the `geist` package's variable font (src/assets/fonts/README.md
// says how they were cut): the Latin subset, preloaded, and Latin Extended
// (player names such as Muharemović or Šeško), which the browser only
// downloads for a page that uses one of its characters. globals.css stacks
// them in that order.
//
// The automatic metric-adjusted fallback is off: it would come before the
// Latin Extended family in the stack and catch those characters first.

export const geist = localFont({
  src: "../assets/fonts/geist-latin.woff2",
  variable: "--font-geist",
  weight: "100 900",
  display: "swap",
  adjustFontFallback: false,
});

export const geistExt = localFont({
  src: "../assets/fonts/geist-latin-ext.woff2",
  variable: "--font-geist-ext",
  weight: "100 900",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF",
    },
  ],
});

/** The two font variables, for <html>. */
export const fontVariables = [geist, geistExt].map((f) => f.variable).join(" ");
