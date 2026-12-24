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
