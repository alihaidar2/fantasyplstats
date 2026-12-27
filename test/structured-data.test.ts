import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadRecaps } from "../src/lib/recaps";
import { breadcrumbJsonLd, pageBreadcrumb, recapJsonLd, serializeJsonLd, websiteJsonLd, type JsonLdObject } from "../src/lib/structured-data";

const parse = (data: JsonLdObject) => JSON.parse(serializeJsonLd(data));

describe("structured data", () => {
  it("escapes < so a name can't close the script, and parses back the same", () => {
    const data = breadcrumbJsonLd(["Players", "/players/"], ["</script><!-- O'Brien & \"Jr\"", "/players/1/"]);
    const json = serializeJsonLd(data);
    expect(json).not.toContain("<");
    expect(json).toContain("\\u003c/script>");
    expect(JSON.parse(json)).toEqual(data);
  });

  it("lists breadcrumbs in order with absolute URLs, small enough for hundreds of pages", () => {
    const data = breadcrumbJsonLd(["Players", "/players/"], ["Alexander-Arnold", "/players/1234/"]);
    expect(parse(data)).toEqual({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Players", item: "https://fantasyplstats.com/players/" },
        { "@type": "ListItem", position: 2, name: "Alexander-Arnold", item: "https://fantasyplstats.com/players/1234/" },
      ],
    });
    expect(serializeJsonLd(data).length).toBeLessThan(320);
  });

  it("places a fixed page where the menu does, and refuses one that isn't below a section's page", () => {
    const names = (path: string) => parse(pageBreadcrumb(path)).itemListElement.map((i: { name: string }) => i.name);
    expect(names("/tools/planner/")).toEqual(["Tools", "Squad planner"]);
    expect(names("/players/prices/")).toEqual(["Players", "Price changes"]);
    expect(names("/projections/")).toEqual(["Players", "Expected points"]);
    expect(names("/fixtures/schedule/")).toEqual(["Fixtures", "Doubles and blanks"]);
    expect(() => pageBreadcrumb("/players/")).toThrow();
    expect(() => pageBreadcrumb("/nowhere/")).toThrow();
  });

  it("names the site and its publisher on the home page", () => {
    const [site, publisher] = parse(websiteJsonLd())["@graph"];
    expect(site).toMatchObject({ "@type": "WebSite", name: "FPL Stats", alternateName: ["Fantasy PL Stats", "fantasyplstats.com"], url: "https://fantasyplstats.com/" });
    expect(publisher).toEqual({ "@type": "Organization", "@id": site.publisher["@id"], name: "FPL Stats", url: "https://fantasyplstats.com/", logo: "https://fantasyplstats.com/icon.svg" });
  });

  it("describes a recap as the site's article, with no person as its author", () => {
    const [recap] = loadRecaps(path.join(__dirname, "fixtures", "recaps"));
    const [article, crumbs] = parse(recapJsonLd(recap))["@graph"];
    const url = `https://fantasyplstats.com${recap.path}`;
    expect(article).toMatchObject({ "@type": "Article", headline: recap.headline, datePublished: recap.generatedAt, url, mainEntityOfPage: url });
    expect(Number.isNaN(Date.parse(article.datePublished))).toBe(false);
    expect(article.author).toMatchObject({ "@type": "Organization", name: "FPL Stats" });
    expect(article.publisher["@id"]).toBe(article.author["@id"]);
    expect(crumbs["@type"]).toBe("BreadcrumbList");
    expect(crumbs.itemListElement.at(-1)).toMatchObject({ position: 2, name: `Gameweek ${recap.gameweek}`, item: url });
    expect(JSON.stringify(article)).not.toContain('"Person"');
  });
});
