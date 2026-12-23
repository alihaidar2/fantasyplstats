# Recorded gameweeks (2026/27)

Raw FPL responses for settled gameweeks of the 2026/27 season, for the recap eval harness and recap tests (PLAN.md step 5b). Nothing here calls FPL. `evals/references/2026-27/` holds the reference stories drafted from this data.

**Recorded:** GW1–10 on 23 November 2026 and GW11–16 on 23 December 2026 (`manifest.json` has the time of the last run). The `gw01`–`gw10` folders are still the November files; `bootstrap-static.json` and `element-history.json` were written again in December for all 16 gameweeks. Every history row the November recording had for GW1–10 came back unchanged.

## Files

| File | Contents |
| --- | --- |
| `manifest.json` | When and where the last run recorded, every gameweek in the folder, the ones that run skipped (with reasons), and counts |
| `bootstrap-static.json` | `events`: all 38 gameweeks exactly as FPL sent them (averages, highest score, `most_captained`, `most_transferred_in`, `top_element_info`, `chip_plays`, `transfers_made`, `ranked_count`, ...). `teams`, `element_types` and `elements` are trimmed to identity fields (players: `id`, `code`, `first_name`, `second_name`, `web_name`, `team`, `team_code`, `element_type`). |
| `gwNN/fixtures.json` | `fixtures/?event=N` as sent, including the per-fixture `stats` (goals, assists, cards, saves, bonus, BPS, defensive contribution) |
| `gwNN/live.json` | `event/N/live/`: each player's gameweek `stats` and the points breakdown in `explain`. Players with 0 minutes and 0 points are dropped, and so are two `stats` fields (see Trimming). |
| `gwNN/dream-team.json` | `dream-team/N/` as sent: the top XI and `top_player` |
| `element-history.json` | `element-summary/{id}/` `history` rows for every player with minutes in a recorded gameweek, keyed by player id. Rows are trimmed to the fields Step 5a's `historyEntrySchema` keeps (including `round`, `fixture`, `opponent_team`, `value`, `selected` and `transfers_balance`) and limited to the recorded rounds. |

Each JSON file has one array item or object entry per line, so it can be grepped and diffed.

## Trimming

- **Total size:** about 6.2 MB for GW1–16. Each gameweek adds about 0.4 MB: 0.25 MB in its folder and 0.15 MB of history.
- **`live.json`:** players with 0 minutes and 0 points are dropped. That's about half the players and half the file, and no information is lost: an absent player had 0 minutes and 0 points that gameweek.
- **`live.json` fields:** FPL added `can_auto_sub_in` and `can_auto_sub_out` to `stats` after November. They are dropped so every gameweek has the same fields.
- **`bootstrap-static`:** reduced to `events` plus identity fields. Prices, form, news and season totals change daily and would make the recording look inconsistent with the gameweeks it covers.
- **`element-summary`:** only the trimmed `history` rows are kept. `fixtures` (upcoming games) and `history_past` are dropped.
- **History coverage:** players who never played in a recorded gameweek have no history. Their ownership isn't recorded.

## Gotchas

- **Teams:** a player's `team` in `bootstrap-static.json` is the player's club at recording time. For the club in a given gameweek, use the history row's `fixture` and `was_home` (home: `team_h`, away: `team_a`).
- **Ownership:** `selected` in a history row is a count of managers, not a percentage. `events[].ranked_count` is the closest denominator in this data.
- **Most transferred in:** `events[].most_transferred_in` is ranked by transfers in. `transfers_balance` in history is net (in minus out), so the two can name different players.
- **GW1:** `transfers_made` is 0, and every `transfers_balance` is 0.

- **Fixture difficulty:** `team_h_difficulty` and `team_a_difficulty` are FPL's ratings on the day of recording, and FPL revises them. They are the only values in the GW1–10 folders that had changed by December.
- **Red cards:** in GW16 both Brentford keepers have 4 goals conceded in a 1-4 defeat: the one sent off and his replacement. Adding up a club's keepers doesn't always give its goals conceded.
- **No injury news:** the recording has none, so `scripts/recorded-gameweeks.ts` replays every gameweek, the latest included, as a past one.

## Recording more gameweeks

```sh
npm run recap:record                                                # every settled gameweek not recorded yet
npm run recap:record -- --from 10 --to 10 --out /tmp/gw10           # one gameweek, somewhere else, to compare
```

Options:

- `--from`, `--to`: the gameweek range (default: from the one after the last recorded to the latest settled one).
- `--out <dir>`: the output folder (default this one).
- `--allow-unsettled`: also record gameweeks whose points are still provisional. Don't commit those.

A gameweek is recorded only once `finished` and `data_checked` are both true. Folders of gameweeks outside the range are left alone; `bootstrap-static.json`, `element-history.json` and `manifest.json` are written again for everything in the folder.

The script makes one request for `bootstrap-static`, three per gameweek and one per player who has played, around 490 in all. They all go through one limiter, so at most 5 are in flight. Everything is validated before anything is written.

Check the diff before committing: rows for past rounds shouldn't change, but `events` (future gameweeks) and players' current clubs can. If a recorded number moved, re-check the reference stories. `evals/README.md` has the remaining steps for the eval.
