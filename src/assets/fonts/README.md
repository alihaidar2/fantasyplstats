# Fonts

Geist (variable, weights 100 to 900), cut into two subsets from `node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2`. The whole file is 70 KB; the Latin subset every page preloads is 28 KB. Licence: SIL Open Font License 1.1 (`LICENSE.txt`).

- `geist-latin.woff2`: Latin, punctuation, arrows and the ▲ ▼ marks.
- `geist-latin-ext.woff2`: Latin Extended (Muharemović, Šeško), downloaded only by a page that uses one of its characters.

`src/app/fonts.ts` loads them. To rebuild after a `geist` update (needs `pip install fonttools brotli`):

```sh
SRC=node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2
FEATURES=kern,liga,calt,ccmp,locl,mark,mkmk,tnum,pnum,frac,case,zero
pyftsubset $SRC --flavor=woff2 --layout-features=$FEATURES --output-file=src/assets/fonts/geist-latin.woff2 \
  --unicodes="U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2190-2193,U+2212,U+2215,U+25B2,U+25B6,U+25BC,U+25C0,U+2713,U+FEFF,U+FFFD"
pyftsubset $SRC --flavor=woff2 --layout-features=$FEATURES --output-file=src/assets/fonts/geist-latin-ext.woff2 \
  --unicodes="U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF"
```

The second list is the `unicode-range` in `fonts.ts`: keep the two the same.
