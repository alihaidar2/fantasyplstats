# Team news: test plan

Written and committed on 26 December 2026, before any of the results below were looked at. The results, and whether this plan was kept to, go in [team-news-evidence.md](team-news-evidence.md).

## The question

Told the real minutes in advance, the expected-points model ranks players at about 0.775; with its own minutes forecast, about 0.54 ([projections.md](projections.md)). How much of that gap could free, permitted team news close: FPL's own injury flags and news text, and knowing who played in a cup or European match in midweek?

Nothing here changes the site. It is a measurement, to decide what is worth building.

## Data

All already on the research machine; nothing is fetched.

- **Player-matches, the forecast and the scoring**: the backtest's table and the minutes study's code (`/home/claude/research/backtest`, `/home/claude/research/minutes`), unchanged. The **base** forecast is the minutes model that shipped as `rules-2` (60 trees of 15 leaves, 35 inputs, carried-over inputs), walked forward exactly as in [minutes-model-evidence.md](minutes-model-evidence.md). Points are the backtest's rules model fed the four minutes outputs.
- **Flags**: the public FPL Core Insights dataset (`olbauday/FPL-Elo-Insights`, cloned 23 December 2026) keeps one row per player per gameweek of FPL's `status`, `chance_of_playing_next_round` and, from 2025/26, `news`. I checked, without looking at any outcome, when those rows were written: the row labelled gameweek *g* has minutes through gameweek *g* and, in most weeks, the prices of gameweek *g*+1's deadline. So it is what FPL showed some hours before the **next** deadline. It has no `news_added` time (the column is empty).
- **Which deadlines count**: a deadline is used only if at least 99.5% of the players in the row labelled the gameweek before have exactly the price the backtest's table has at that deadline. Prices change once a night, so this means the row was written after the last price change before the deadline. Deadlines that fail are left out, whatever their results. From the check already made this keeps about 25 deadlines of 2024/25 (from gameweek 13), 27 of 2025/26 (from gameweek 12) and 15 of 2026/27 (gameweeks 2 to 16).
- **Flagged** means `status` is not `a`, or `chance_of_playing_next_round` is under 100. A player with no row is unflagged.
- **Cup and European matches**: the same dataset has every match and each player's minutes for the League Cup, the three European competitions and, in 2026/27, the Super Cup and Community Shield. It has no FA Cup for 2025/26 and no European knockout rounds for 2025/26. So this part uses 2025/26 gameweeks 1 to 21 (before the FA Cup third round) and 2026/27 gameweeks 1 to 16: 37 gameweeks. A club's midweek match is one of these that kicked off 4 days or less before its league match.

## Measures

As in the minutes study: start Brier score over every player-match; per gameweek, rank correlation between expected and actual points among relevant players (owned by 1% or more, or a start in the club's last three). Differences are paired on the same gameweeks, with 95% intervals from 2,000 resamples of gameweeks.

## Part A: where the gap is (bounds, nothing fitted)

On the flag deadlines. "Truth" for a row means its four minutes outputs are replaced by what happened (started, played, played 60, minutes).

| Forecast | Meaning |
| --- | --- |
| Base | The shipped minutes model, no flags |
| Truth everywhere | The whole gap |
| Truth for flagged players only | The most any use of flags could give: knowing for certain whether each flagged player plays |
| Truth for unflagged players only | What is left once every flag is resolved: rotation, rest and late news that FPL had not flagged |
| Truth for unflagged players the base gave a start chance of 70% or more | Regulars left out without warning |
| Truth for unflagged players under 30% | Fringe players who started without warning |
| Truth for unflagged players in between | |

Each is reported as rank correlation and as a share of (truth everywhere − base). The shares need not add to 100%.

Also counted: of the players the base gave 70% or more who did not start, how many were flagged.

## Part B: using the flags (walk-forward)

1. **The site's rule**: every output multiplied by `chance_of_playing_next_round` ÷ 100 (no flag: unchanged). Nothing fitted.
2. **A fitted adjustment**: for start, plays and plays 60, a logistic regression on the base's own log-odds plus one indicator for each flag group (75%; 50%; 25%; 0% injured; 0% suspended; 0% unavailable or gone; any other flagged state); for minutes, a linear regression on the base's minutes, the indicators and their products with the base's minutes, kept between 0 and 90. Refitted before each gameweek on every earlier flag deadline.
3. **The same with the news text** (2025/26 and 2026/27 only): indicators added for text that gives an "expected back" date on or before the gameweek's last kickoff, a later date, "unknown return", a suspension, a loan or transfer away, illness. Refitted the same way on the deadlines that have text.

The first 12 flag deadlines are training only. Variants 1 and 2 are scored on all later ones; variant 3 against variant 2 refitted on the same text deadlines, after 12 of those.

**Rule.** A variant helps if start Brier **and** points rank correlation both improve with 95% intervals clear of zero: 1 against the base (is the site's present rule justified?), 2 against 1 (is fitting worth it?), 3 against 2 (does the text say more than the flag?). Whatever comes out is reported. Also reported, without a rule: the best XI's points for 1 and 2 against the base, and what is left of the gap after the better of them.

## Part C: midweek matches

On the 37 gameweeks with cup and European minutes.

1. **Described**: among players the base gave 70% or more, the start rate and the base's average forecast, split by what they did in a midweek match within 4 days (club had none; didn't play; under 60 minutes; 60 or more).
2. **Bound**: truth for every player of a club that had a midweek match within 4 days, base elsewhere; and truth only for those who played 60 minutes or more in it. Rank correlation and share of the gap.
3. **Fitted**: the Part B form with, instead of flag groups: club had a midweek match within 4 days before; the player's minutes in it ÷ 90; he played 60 or more in it; that last one times the base's log-odds; the club has a cup or European match within 4 days after; days since the club's last match of any kind (capped at 14). The first 12 of the 37 gameweeks are training only. Same rule as Part B, against the base.

## Part D: described only (decides nothing)

- **Two gameweeks ahead.** For each flag group (and text class where there is text): the share who played in the gameweek after next, beside what the site's "halve the doubt" rule assumes.
- **After an international break** (a club's first league match after 12 or more days without one, September to March): the base's start Brier there and elsewhere.

## Not tested, and why

Official line-ups, press conferences, bookmakers' odds, call-ups and creators' expected line-ups have no history on this machine. The report says what would have to be recorded, for how long, and what it would cost.

## Housekeeping

Python in `evals/team-news/`, one thread, heavy runs under the shared lock. No settings are searched: one form per part, as above. Any departure is listed in the evidence file.
