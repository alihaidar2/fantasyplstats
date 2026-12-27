# Getting found in search: what only you can do

The site itself lets search engines in: nothing blocks them, every page worth finding is in the sitemap, and each page names its own address. What is left needs your accounts. In order of value; about half an hour in all.

## 1. Google Search Console

This tells you what Google has listed, what it left out and why. Without it, nobody can tell.

1. Go to [search.google.com/search-console](https://search.google.com/search-console) and sign in with the Google account you want to keep this under.
2. Choose **Add property**, then the **Domain** box (not "URL prefix"), and enter `fantasyplstats.com`. A Domain property covers the address with and without `www`, which matters here because both have been listed.
3. Google shows a line of text starting `google-site-verification=`. Copy it.
4. Where you manage the domain's DNS (the company you renew the domain with, unless you moved DNS elsewhere), add a record: type **TXT**, name **@** (or blank), value: the line you copied. Leave every other record as it is, including other TXT records.
5. Back in Search Console, choose **Verify**. If it fails, wait a few hours and try again: a new record can take up to two or three days to be seen.
6. Keep the record for good. Removing it ends your access.

Why this method: a Domain property can only be verified through DNS, and it needs no change to the site, so no rebuild or redesign can break it.

Then:

7. Open **Sitemaps**, enter `https://fantasyplstats.com/sitemap.xml` and submit. It should say "Success" and about 900 pages.
8. In the bar at the top, paste `https://fantasyplstats.com/` and choose **Request indexing** if it isn't listed. Do the same for these, one at a time (there is a small daily limit):
   - `https://fantasyplstats.com/fixtures/`
   - `https://fantasyplstats.com/fixtures/schedule/`
   - `https://fantasyplstats.com/players/prices/`
   - `https://fantasyplstats.com/players/availability/`
   - `https://fantasyplstats.com/players/suspensions/`
   - `https://fantasyplstats.com/tools/rivals/`
9. After a week or two, look at **Pages** (what is listed, and the reason for each page that isn't) and **Performance** (what people typed before they saw the site). "Page with redirect" and "Alternate page with proper canonical tag" are expected: those are the old addresses and the `www` copies. "Excluded by noindex" is expected for the watchlist and for players who have left and never played.

## 2. Send `www` to the main address

A search index has pages under both `www.fantasyplstats.com` and `fantasyplstats.com`, so the site seems to answer at both. Every page names the one without `www` as the real one, which search engines mostly follow, but a redirect settles it.

First open `https://www.fantasyplstats.com/fixtures/`. If the address bar already changes to the one without `www`, this is done: skip to section 3.

1. Open the site's Static Web App in the [Azure portal](https://portal.azure.com) and choose **Custom domains**.
2. Select `fantasyplstats.com` (no `www`), then **Set default**. Azure then redirects the app's other addresses to it.
3. Open the `www` address again. The address bar should now change.

**One cost to know first:** a browser keeps a saved squad, watchlist and league separately for each address. Anyone who has been using `www` will need to import their team once more. That is a reason to do it soon, while few people do. **Unset default** undoes it.

## 3. Bing Webmaster Tools

Bing's list also feeds some other search engines. Do this after section 1.

1. Go to [bing.com/webmasters](https://www.bing.com/webmasters) and sign in.
2. On **My Sites**, choose **Import**, sign in with the same Google account and allow it. Pick `fantasyplstats.com`. This verifies the site and brings the sitemap with it, with no second DNS record.
3. Open **Sitemaps** and check `https://fantasyplstats.com/sitemap.xml` is there. If not, submit it.

Importing gives Bing access to read your Search Console sites. If you would rather not, choose **Add site manually** and verify with the DNS record it offers.

## 4. The GitHub repository

It is what a search for the site's name finds today, so make it lead to the site. On [the repository's page](https://github.com/alihaidar2/fantasyplstats), select the gear beside **About**:

- **Website**: `https://fantasyplstats.com` (it has `www` now).
- **Description**: `Free Fantasy Premier League stats and tools: fixture difficulty, live mini-league table, transfer and chip planners, injuries, price changes and expected points. The site behind fantasyplstats.com.`
- **Topics**: `fantasy-premier-league` `fpl` `premier-league` `football` `fantasy-football` `nextjs` `typescript` `azure-static-web-apps`

## 5. Links from other places

Search engines trust a new site mostly by who links to it, and no change to the code replaces that. Where you already belong and it is welcome:

- your profile on GitHub, LinkedIn and haidartechsolutions.com;
- an FPL community, by answering someone's question with the page that answers it, and saying the site is yours. Read each community's rule on sharing your own site first.

Don't buy links or post the address where it doesn't answer anything.

## What to expect

Search engines take days to weeks to come back to a page, and there is no way to promise a position. The first sign of progress is a search for `fantasyplstats` showing the site. Searches such as "FPL price changes" are held by large sites that publish every day; expect longer, narrower searches first.
