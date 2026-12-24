# Minutes model: the evidence

The test of a better start-chance and minutes model, run on 24 December 2026 to the plan in [minutes-model-plan.md](minutes-model-plan.md). The Python is in `/home/claude/research/minutes/` (`features.py`, `wf.py`, `dev1.py` to `dev3.py`, `final.py`, `export.py`); it reads the backtest's tables and isn't in this repository.

## Development (2023/24 and 2024/25, 76 gameweeks)

This section was written and committed before the final test was run.

The pipeline first reproduced the backtest's figures for the current model exactly (largest gap in any start chance 0.0; start Brier 0.0806 and points rank correlation 0.528 over the 130 gameweeks).

Every row is "candidate minus the current model" on the same gameweeks, with a 95% interval from resampling gameweeks. Lower is better for the Brier score and the minutes miss; higher for rank correlation.

| Candidate | Start Brier (0.0806 now) | Points rank correlation (0.5467 now) | Minutes average miss (14.02 now) |
| --- | --- | --- | --- |
| **Linear, more inputs** | | | |
| + A congestion | +0.0002 (+0.0001 to +0.0003) | −0.0003 (−0.0007 to +0.0002) | 14.03 |
| + B competition | +0.0003 (+0.0001 to +0.0005) | −0.0010 (−0.0020 to −0.0001) | 14.01 |
| + C return from absence | +0.0003 (−0.0002 to +0.0008) | −0.0012 (−0.0028 to +0.0004) | 13.57 |
| + D rotation | +0.0001 (0.0000 to +0.0002) | −0.0009 (−0.0013 to −0.0005) | 14.06 |
| + E doubles and season start | +0.0003 (+0.0002 to +0.0005) | 0.0000 (−0.0004 to +0.0005) | 13.99 |
| + A to D together | +0.0002 (−0.0003 to +0.0007) | −0.0008 (−0.0025 to +0.0009) | 13.67 |
| The backtest's 35 wider inputs, linear | +0.0014 (+0.0010 to +0.0017) | −0.0038 (−0.0064 to −0.0014) | 13.78 |
| One linear model per situation (didn't play, came on, started last match), 13 inputs | −0.0003 (−0.0007 to 0.0000) | −0.0009 (−0.0027 to +0.0008) | 13.69 |
| The same, 35 inputs | +0.0004 (0.0000 to +0.0008) | −0.0021 (−0.0041 to 0.0000) | 13.27 |
| **Boosted trees** (100 trees of 15 leaves unless said) | | | |
| The 13 inputs | −0.0015 (−0.0023 to −0.0008) | +0.0073 (+0.0049 to +0.0100) | 13.35 |
| The 35 wider inputs | −0.0027 (−0.0039 to −0.0017) | +0.0125 (+0.0091 to +0.0164) | 13.05 |
| 35 inputs + A to D (**the best**) | −0.0030 (−0.0042 to −0.0021) | +0.0142 (+0.0111 to +0.0180) | 13.02 |
| 30 trees of depth 3, 13 inputs | +0.0009 (+0.0002 to +0.0015) | −0.0056 (−0.0078 to −0.0033) | 14.68 |
| 60 trees of depth 3, 13 inputs | −0.0006 (−0.0013 to 0.0000) | +0.0012 (−0.0010 to +0.0036) | 13.69 |
| 60 trees of depth 3, 35 inputs | −0.0011 (−0.0021 to −0.0004) | +0.0024 (−0.0002 to +0.0052) | 13.37 |
| **60 trees of 15 leaves, 35 inputs (the ship candidate)** | −0.0023 (−0.0035 to −0.0013) | +0.0109 (+0.0075 to +0.0148) | 13.16 |

What each group adds on top of the boosted model with 35 inputs (candidate minus that model):

| Group | Start Brier | Points rank correlation |
| --- | --- | --- |
| A congestion | −0.0001 (−0.0002 to +0.0001) | +0.0004 (−0.0003 to +0.0012) |
| B competition | −0.0001 (−0.0003 to +0.0001) | +0.0015 (+0.0002 to +0.0029) |
| C return from absence | −0.0001 (−0.0002 to +0.0001) | +0.0004 (−0.0002 to +0.0010) |
| D rotation | +0.0001 (−0.0001 to +0.0002) | +0.0003 (−0.0003 to +0.0008) |
| E doubles and season start | 0.0000 (−0.0001 to +0.0001) | −0.0001 (−0.0007 to +0.0005) |
| A to D together | −0.0004 (−0.0006 to −0.0001) | +0.0017 (+0.0003 to +0.0031) |

What development says:

- **The four new kinds of input add almost nothing.** In the linear models each makes the start forecast slightly worse. On top of the boosted model none of them alone improves the Brier score with an interval clear of zero, so by the plan's first rule none stays. All four together are worth −0.0004, a seventh of the gain from the model's form.
- **The gain is in the form of the model, not in new information.** The same 13 inputs give −0.0015 when trees read them instead of a straight line; the backtest's wider set of the player's own record (averages over 5 and 10 matches, season totals, three price changes) gives −0.0027. A straight line on those wider inputs is worse than today's model.
- **Hand-made linear forms don't get there.** One model per situation, the simplest piecewise form, gains a tenth of what the trees do.
- **Calibration is not worth adding.** The trees are already better calibrated than the linear model (expected calibration error 0.009 against 0.014). Isotonic and Platt scaling on top improved calibration error further but made the Brier score no better (+0.0001 to +0.0002), so by the plan's fourth rule neither is added.
- **Doubles and season start.** Start Brier, current model against the ship candidate: double-gameweek rows 0.0736 against 0.0719; the second match of a double 0.0855 against 0.0828; gameweeks 1 to 4, 0.1060 against 0.0982. No sign that either needs its own treatment: the dedicated inputs (group E) added nothing.

### The ship candidate

The plan's ladder: the simplest rung that keeps two thirds of the best candidate's gain. The linear rungs keep none of it. Of the two small tree settings the plan listed, 30 trees of depth 3 is worse than today's model and 60 trees of depth 3 keeps about a third.

**Departure from the plan.** The plan listed only those two small settings, and said no settings search beyond the list. Both fell short, while the full model (100 trees of 15 leaves for each of four outputs) would be a table of about 100 KB, over the 60 KB cap. I tried one setting between them, chosen for size and not for score: the backtest's own tree shape (15 leaves) cut to 60 trees, with the learning rate raised from 0.07 to 0.1 to suit fewer trees. This was done on development data only, before the final test was touched, and it is the only unlisted setting tried. It keeps 74% of the best candidate's Brier gain and 76% of its rank-correlation gain, and its table is about 60 KB.

So the ship candidate is: **boosted trees, 60 trees of 15 leaves for each of the four outputs, on the backtest's 35 minutes and crowd inputs (missing values as 0), with none of the groups A to D and no calibration layer.**

### Site mode on development

Inputs built from the same season only, gameweeks 5 on (what the site sees), candidate minus what the site does today (the linear model fitted on carried-over inputs):

| | Start Brier (0.0781 today) | Points rank correlation (0.5523 today) |
| --- | --- | --- |
| Linear model refitted on season-only inputs | +0.0003 (+0.0002 to +0.0004) | −0.0014 (−0.0019 to −0.0010) |
| Ship candidate fitted on carried-over inputs | −0.0018 (−0.0022 to −0.0013) | +0.0095 (+0.0070 to +0.0120) |
| **Ship candidate fitted on season-only inputs** | −0.0020 (−0.0025 to −0.0015) | +0.0100 (+0.0074 to +0.0126) |
| Full boosted model on season-only inputs | −0.0022 (−0.0028 to −0.0017) | +0.0121 (+0.0095 to +0.0147) |

The shipped table will be fitted on season-only inputs: it is slightly better there, and it is what the site computes.

### What goes to the final test

One candidate against the ship rule: the ship candidate above, with carried-over inputs for rules 1 to 3 and fitted on season-only inputs for rule 4. For the record only: the full boosted model with and without A to D, and each group alone.

## The final test (2025/26 and 2026/27 gameweeks 1 to 16, 54 gameweeks)

Run once, after the section above was committed. Ship candidate minus the current model on the same gameweeks; 95% intervals from 2,000 resamples of gameweeks.

| Measure | Current model | Ship candidate | Difference (95% interval) |
| --- | --- | --- | --- |
| **Start chance, Brier score** (40,383 player-matches) | 0.0806 | 0.0770 | **−0.0036 (−0.0057 to −0.0022)** |
| Start chance, log loss | 0.2676 | 0.2500 | −0.0176 (−0.0267 to −0.0112) |
| Start chance, calibration error (ten bins) | 0.0066 | 0.0069 | |
| Expected minutes, average miss | 13.48 | 12.66 | −0.83 (−0.91 to −0.74) |
| Expected minutes, root mean squared error | 22.09 | 21.33 | −0.76 (−1.04 to −0.53) |
| **Points, rank correlation** (relevant players) | 0.5013 | 0.5190 | **+0.0176 (+0.0110 to +0.0261)** |
| Points, average miss | 1.956 | 1.941 | −0.015 (−0.024 to −0.008) |
| Points, root mean squared error | 2.796 | 2.776 | −0.020 (−0.032 to −0.011) |
| Points, variation explained | 15.9% | 17.1% | +1.2 points (+0.7 to +1.9) |
| Best XI, points a gameweek | 52.6 | 54.3 | +1.7 (−0.3 to +3.8) |

By season, the two halves agree: 2025/26 start Brier −0.0033 (−0.0054 to −0.0020) and rank correlation +0.0153 (+0.0092 to +0.0231); 2026/27 to gameweek 16, −0.0046 (−0.0097 to −0.0017) and +0.0232 (+0.0078 to +0.0467).

Groups. Difference in start Brier (every player-match) and in points average miss (relevant players), with the 99.4% interval the rule uses (0.05 ÷ 8 groups):

| Group | Start Brier | 99.4% interval | Points average miss | 99.4% interval |
| --- | --- | --- | --- | --- |
| Goalkeepers | −0.0018 | −0.0038 to −0.0005 | −0.033 | −0.044 to −0.023 |
| Defenders | −0.0032 | −0.0070 to −0.0011 | −0.014 | −0.027 to −0.004 |
| Midfielders | −0.0042 | −0.0073 to −0.0023 | −0.007 | −0.025 to +0.005 |
| Forwards | −0.0046 | −0.0076 to −0.0019 | −0.034 | −0.053 to −0.016 |
| Up to £4.9m | −0.0018 | −0.0036 to −0.0007 | −0.015 | −0.025 to −0.006 |
| £5.0m to £6.4m | −0.0066 | −0.0119 to −0.0034 | −0.014 | −0.034 to +0.002 |
| £6.5m to £8.9m | −0.0050 | −0.0086 to −0.0016 | −0.020 | −0.035 to −0.004 |
| £9.0m and over | −0.0078 | −0.0174 to +0.0005 | −0.033 | −0.089 to +0.025 |

Every group improved on both measures; none has an interval wholly on the worse side, at 99.4% or at 95%.

Also: double-gameweek rows −0.0007 (−0.0029 to +0.0031), a tie on few rows; the second match of a double −0.0045 (−0.0083 to −0.0027); gameweeks 1 to 4, −0.0129 (−0.0262 to −0.0030).

**Site mode** (inputs from the same season only, gameweeks 5 on, 46 gameweeks; the candidate fitted on season-only inputs, against what the site does today):

| Measure | Today | Ship candidate | Difference (95% interval) |
| --- | --- | --- | --- |
| Start chance, Brier score | 0.0767 | 0.0743 | −0.0024 (−0.0030 to −0.0019) |
| Start chance, calibration error | 0.0084 | 0.0059 | |
| Expected minutes, average miss | 12.58 | 12.10 | −0.48 (−0.56 to −0.40) |
| Points, rank correlation | 0.5085 | 0.5222 | +0.0137 (+0.0102 to +0.0176) |
| Points, average miss | 1.948 | 1.938 | −0.010 (−0.015 to −0.006) |
| Best XI, points a gameweek | 53.7 | 54.0 | +0.3 (−1.9 to +2.3) |

No group was worse in site mode either (the weakest: midfielders' points miss −0.001, −0.011 to +0.009 at 99.4%; goalkeepers' start Brier −0.0005, −0.0013 to +0.0002).

### The ship rule

| Rule | Result |
| --- | --- |
| 1. Start Brier improves, 95% interval clear of zero | **Pass**: −0.0036 (−0.0057 to −0.0022) |
| 2. Points rank correlation improves, 95% interval clear of zero | **Pass**: +0.0176 (+0.0110 to +0.0261) |
| 3. No position or price group clearly worse | **Pass**: all eight improved on both measures |
| 4. Site mode: both point estimates improve | **Pass**: −0.0024 and +0.0137 |

It ships, as model `rules-2`.

What it does not show: the best XI's gain is not clear of zero (+1.7, −0.3 to +3.8; in site mode +0.3). The model ranks players and forecasts starts measurably better; whether that is worth points to someone picking a team is not established by this test.

### For the record (these decided nothing)

Each against the current model on the final test, and against the full boosted model on the 35 inputs:

| Model | Start Brier | Points rank correlation | Start Brier against the 35-input model |
| --- | --- | --- | --- |
| Full boosted, 35 inputs | −0.0041 (−0.0062 to −0.0026) | +0.0204 (+0.0134 to +0.0292) | |
| + A congestion | −0.0042 | +0.0209 | −0.0001 (−0.0002 to 0.0000) |
| + B competition | −0.0042 | +0.0212 | −0.0001 (−0.0003 to +0.0001) |
| + C return from absence | −0.0041 | +0.0208 | 0.0000 (−0.0002 to +0.0001) |
| + D rotation | −0.0041 | +0.0212 | 0.0000 (−0.0001 to +0.0002) |
| + A to D (the best on development) | −0.0044 (−0.0064 to −0.0029) | +0.0219 (+0.0151 to +0.0305) | −0.0003 (−0.0005 to 0.0000) |

The final test agrees with development: congestion, competition, return from absence and rotation, as far as league data can measure them, add next to nothing once the trees have a player's own record. The shipped model keeps 82% of the best model's Brier gain and 80% of its rank-correlation gain, in a table a tenth of the size that needs none of the extra inputs.

Why so little? A guess, not a finding: a player's last few matches already carry most of what these inputs try to say (a rotated or returning player shows it in his own minutes), league kickoffs miss the European and cup matches that cause most rotation, and FPL's four positions are too coarse to say who competes with whom.

## What shipped

- **Model `rules-2`**: start chance, chance of playing, chance of 60 minutes and expected minutes each from 60 boosted trees of 15 leaves on 35 inputs (`src/lib/stats/projections/minutes-trees.ts`). Everything after the minutes forecast is unchanged.
- **The table** (`minutes-table.json`, 59 KB, read by the build only): LightGBM fits on 113,260 player-matches of 2022/23 to 2025/26 with season-only inputs, each threshold replaced by the shortest decimal that splits the fitted rows identically, leaf values rounded to 0.0001 (0.01 minutes). **Nothing from 2026/27 is in it**, so the site's own test of this season (`npm run projections:eval`, and the table on `/projections/`) is out of sample for the minutes model. On the fitted rows the table is within 0.001 of LightGBM's raw score (0.08 minutes); on 2026/27 rows it gives the same start Brier to five places (0.08519).
- **TypeScript against Python**: `scripts/minutes-port-check.ts` rebuilt the 35 inputs and ran the table for all 10,636 player-matches of 2026/27 gameweeks 1 to 16: largest gap in any input 6 × 10⁻¹⁴, in any output 2 × 10⁻¹⁶.
- **The site's own test**, this season's snapshot, gameweeks 5 to 16:

| | `rules-1` | `rules-2` |
| --- | --- | --- |
| Start chance, Brier score (8,087 player-matches) | 0.0877 | 0.0856 |
| Rank correlation with points | 0.472 (0.434 to 0.514) | 0.488 (0.451 to 0.527) |
| Average miss, points | 1.989 | 1.970 |
| Best XI, points a gameweek | 50.0 | 50.8 |
| Rank correlation 2 and 3 gameweeks ahead | 0.409, 0.372 | 0.415, 0.373 |

- **The 130 gameweeks**, scored by the original backtest's code with the candidate walked forward (carried-over inputs): rank correlation 0.541 (0.530 to 0.553) against 0.528; start Brier 0.078 against 0.081; average miss 1.86 against 1.87; variation explained 19.0% against 18.2%; best XI 56.4 against 55.8 (difference +0.6, −0.7 to +1.9). These are the figures now in `backtest.ts`. The backtest's "boosted crowd-aware minutes" reference was 0.544.

## Did the work keep to the plan?

Yes, with these departures:

1. **One unlisted tree setting** (60 trees of 15 leaves, learning rate 0.1), tried on development only, described above. It became the ship candidate.
2. **The shipped table is fitted on rows before 2026/27**, not on every row available. The plan didn't say. Leaving this season out costs a few thousand rows and keeps the site's published test of this season honest. The final test's own refits for 2026/27 gameweeks 1 to 6 are this same fit.
3. **The 60 KB cap** is met at 59 KB by rounding leaf values to four decimals. A version with thresholds kept closer to LightGBM's own came to 67 KB with no measurable difference and was dropped.
4. The final test's "for the record" runs and the 130-gameweek figures were run after the ship decision, in a second pass; a machine restart fell between them. No result of the first pass was changed.
5. A slip found by the port check: in the Python table, the season totals of the one gameweek not yet played (2026/27 gameweek 17) were one match behind. No model was fitted or scored on those rows; the port check leaves them out.

## Caveats

- League matches only; no European or cup dates, no injury flags, press conferences or line-ups. The headroom the backtest found (0.775 with real minutes) is still there: this closes about 5% of the gap from 0.528.
- Kickoff times are as played. This only touches the congestion inputs, which did not ship.
- Ownership, net transfers and price are deadline values; a build some hours earlier sees slightly less.
- Starts on the site are inferred from minutes (46 or more); the table was fitted to FPL's real starts where the archive has them.
- The trees know the gameweek's number and whether it is a double, so a double's forecast is its own. Double-gameweek rows were a tie on the final test (818 rows), which is too few to say more.
- FPL's flag is still applied by multiplication, untested, exactly as before.
- Boosted trees can step where a straight line would slide: two players with nearly the same record can differ by a few points of start chance. The calibration table shows no bias from it.
- The intervals resample gameweeks, so they allow for a gameweek's players moving together; they do not allow for the choice of candidate, which is why that was made on other seasons.

## Running it again

`features.py` builds both input tables from the backtest's `work/preds.pkl`; `dev1.py` to `dev3.py` are development; `final.py` and `final2.py` the final test; `ship.py` fits the table, writes `minutes-table.json` and the port check's reference. One CPU thread throughout. `docs/projections.md` says how to refit the table each summer.
