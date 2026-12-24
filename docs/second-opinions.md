# Second opinions

[`/players/opinions/`](https://fantasyplstats.com/players/opinions/) puts every view the site has of a player for the next gameweek side by side, and shows where they disagree. The rules are in `src/lib/stats/opinions.ts`, the sources in `src/lib/opinion-pages.ts`.

```mermaid
flowchart LR
  M["Model<br>expected points"] --> V["One scale:<br>high, middle, low"]
  E["Elite managers<br>teams at the last deadline"] --> V
  C["Creators<br>calls for this gameweek"] --> V
  W["Crowd<br>ownership, net transfers"] --> V
  F["FPL's own figure<br>deadline archive"] --> V
  V --> T["Table"]
  V --> A["High with every source"]
  V --> D["Where they disagree"]
```

There is no combined score: the site has no evidence for how much each source should count.

## The scale

| Source | High | Low | Otherwise |
| --- | --- | --- | --- |
| Model, FPL's figure | Top 6 goalkeepers, 15 defenders, 15 midfielders, 9 forwards (three for each place in a squad) | Outside twice that, or a forecast of zero | Middle |
| Elite managers | A quarter or more own him | Fewer than one in ten | Middle |
| Crowd | The same shares of all managers, then one level up or down when a net 1% of all managers have bought or sold him since the last deadline | | Middle |
| Creators | More are buying or captaining him than selling | More are selling | Middle when level; no reading when nobody named him |

- Tied players share a place. A tie across the edge of the top group is high only if all of it fits.
- A creator who buys and captains the same player counts once. Not being named is not a view against a player: creators name only their own moves.
- The thresholds are choices made to be easy to explain. They were not fitted to results.

## The lists

- **Table**: players at least one source has high, or owned by 5% or more.
- **Sources disagree**: one source high and another low. Middle, or no reading, disagrees with nobody.
- **High with every source**: every source that has a reading (two at least) is high. Players more sources have spoken on come first, then the most owned.
- **Where they disagree**: for each source, the player it has high that the most others have low (then the one it has highest); then, for each source, the player it has low that the most others have high (then the most owned). Each player appears once. Players FPL gives a 0% chance of playing are left to the table.

## What is known about each source

| Source | Evidence |
| --- | --- |
| Model | [projections.md](projections.md): rank correlation 0.53 against 0.41 for form over 130 gameweeks; 18% of the variation explained. |
| Elite managers | Gameweeks 2 to 16 of 2026/27, 18 managers, players bought by two or more of them: 4.25 points in the next gameweek, against 5.30 for the same number of the crowd's most-bought (difference −1.05, 95% interval −3.43 to +0.59). No sign of an edge, in a small sample. Their ownership did improve the ranking of [transfer ideas](transfer-ideas-evidence.md). |
| Creators | Too few graded gameweeks. A group can be judged after about one full season, one creator after two or more. |
| Crowd | The most-owned XI scored 48.6 points a gameweek over the same 130 gameweeks, against 55.8 for an XI picked fresh each week from the model. |
| FPL's figure | One past gameweek could be checked. The deadline archive now saves it and `/projections/` grades it. |

The sources are not independent: they see the same FPL data, the model uses ownership and net transfers in its minutes forecast, and some creators are among the elite managers. **Whether agreement goes with more points has not been tested**, and the page says so.

## Adding a source

Write a function in `opinion-pages.ts` that returns an `OpinionSource` (its texts and a `read(playerId)`), or null when the build lacks its data, and add it to `buildSources`. For another group of managers, `eliteSource` is the pattern: `shareView(owners, managers)`. The table, cards, lists and source notes follow the list. Five sources fit a phone's width; with more, the table scrolls inside its card.

FPL's own expected points (`ep_next`) come from the [deadline archive](deadline-archive.md)'s record of the next gameweek, not the snapshot, which leaves them out on purpose. So that column appears once the first capture is made, up to 72 hours before the deadline, and is as old as the last capture.

Every source is optional. With fewer than two the page is a short noindex explanation and leaves the menu, the players pages' links and the sitemap.
