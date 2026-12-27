// The privacy page has to stay true. These tests fail when the code starts to
// save, store or log something the page doesn't tell visitors about: change
// the page (src/app/privacy/page.tsx) with the code, then the test.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearSavedItems, SAVED_ITEMS } from "../src/lib/browser-storage";
import { feedbackHref } from "../src/lib/site";

// Class names only, and Vitest has no Tailwind to read the file with.
vi.mock("@/components/features/matches/md.module.css", () => ({ default: {} }));

const ROOT = join(__dirname, "..");
const files = (dir: string): string[] =>
  readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${dir}/${f.name}`) : /\.tsx?$/.test(f.name) ? [`${dir}/${f.name}`] : []));
/** Without comments, which may name anything. */
const code = (file: string) => readFileSync(join(ROOT, file), "utf8").replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, "$1");
const site = new Map(files("src").map((f) => [f, code(f)]));
const api = new Map(files("api/src").map((f) => [f, code(f)]));

describe("what is saved in the browser", () => {
  /** The text of a constant, wherever it is set; a parameter's default is followed. */
  const valueOf = (name: string, file: string): string | undefined => {
    const text = [site.get(file)!, ...site.values()];
    for (const t of text) {
      const value = new RegExp(`const ${name}(?:: string)? = "([^"]+)"`).exec(t)?.[1];
      if (value) return value;
    }
    const fallback = new RegExp(`\\b${name} = ([A-Z_]+)\\b`).exec(site.get(file)!)?.[1];
    return fallback && valueOf(fallback, file);
  };

  it("is all on the privacy page, and nothing on it is made up", () => {
    const keys = new Set<string | undefined>();
    let writes = 0;
    for (const [file, text] of site) {
      for (const [, name] of text.matchAll(/localStorage\.setItem\(\s*([^,]+),/g)) {
        writes++;
        const key = valueOf(name.trim(), file);
        expect(key, `${file} saves under ${name}, which this test can't read`).toBeDefined();
        keys.add(key);
      }
    }
    expect(writes).toBeGreaterThanOrEqual(SAVED_ITEMS.length);
    expect([...keys].sort()).toEqual(SAVED_ITEMS.map((i) => i.key).sort());
  });

  it("is in localStorage only: no cookies, other storage or service worker", () => {
    for (const [file, text] of site) {
      expect(text, file).not.toMatch(/document\.cookie|cookieStore|sessionStorage|indexedDB|\bcaches\.|serviceWorker|localStorage\[|sendBeacon/);
    }
  });

  it("goes when the button is pressed", () => {
    const removed: string[] = [];
    expect(clearSavedItems(() => ({ removeItem: (key) => void removed.push(key) }))).toBe(true);
    expect(removed).toEqual(SAVED_ITEMS.map((i) => i.key));
    expect(
      clearSavedItems(() => {
        throw new Error("blocked");
      }),
    ).toBe(false);
  });
});

describe("what the server does", () => {
  const all = [...api.values()].join("\n");

  it("reads only a team, a league and the caller's address from a request", () => {
    const index = api.get("api/src/index.ts")!;
    expect(new Set([...index.matchAll(/request\.(\w+(?:\.\w+)?(?:\("[^"]+"\))?)/g)].map((m) => m[1]))).toEqual(
      new Set(['headers.get("x-forwarded-for")', "params.id", 'query.get("entry")', 'query.get("league")']),
    );
  });

  it("keeps things in memory only", () => {
    expect(all).not.toMatch(/node:fs|"fs"|@azure\/(?!functions)|output\.|writeFile|process\.env/);
  });

  it("logs errors, never the caller", () => {
    expect(all.match(/console\.\w+\(/g)).toEqual(["console.warn("]);
    const logged = [...all.matchAll(/\blog\((`.*`)\)/g)].map((m) => m[1]);
    expect(logged.length).toBeGreaterThan(3);
    for (const line of logged) expect(line).not.toMatch(/caller|header|forwarded/);
  });
});

describe("the feedback link", () => {
  afterEach(() => {
    vi.doUnmock("../src/lib/site");
    vi.resetModules();
  });

  /** The footer and the privacy page with an address set, or as they are. */
  async function render(address?: string | null) {
    vi.resetModules();
    if (address !== undefined) {
      vi.doMock("../src/lib/site", async (original) => ({ ...(await original<typeof import("../src/lib/site")>()), FEEDBACK_ADDRESS: address }));
    }
    const { default: FooterContent } = await import("../src/components/layout/footer-content");
    const { default: PrivacyPage } = await import("../src/app/privacy/page");
    return [renderToStaticMarkup(<FooterContent generatedAt="2026-12-26T12:00:00Z" updated="now" />), renderToStaticMarkup(<PrivacyPage />)];
  }

  it("is an email or a page", () => {
    expect(feedbackHref(null)).toBeNull();
    expect(feedbackHref("  ")).toBeNull();
    expect(feedbackHref("hello@example.com")).toBe("mailto:hello@example.com");
    expect(feedbackHref("https://example.com/form")).toBe("https://example.com/form");
  });

  it("leaves nothing behind while there is no address", async () => {
    for (const html of await render(null)) {
      expect(html).not.toMatch(/feedback|mailto:/i);
      expect(html).not.toContain('id="contact"');
    }
  });

  it("is turned on in both places by the one constant", async () => {
    for (const html of await render("hello@example.com")) expect(html).toContain('href="mailto:hello@example.com"');
  });

  it("isn't sent to an address nobody chose", async () => {
    const { FEEDBACK_ADDRESS } = await import("../src/lib/site");
    if (FEEDBACK_ADDRESS === null) for (const html of await render()) expect(html).not.toMatch(/mailto:/);
  });
});
